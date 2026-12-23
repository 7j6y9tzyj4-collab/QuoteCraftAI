import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {parseReceiptAI,parseReceiptText} from "@/lib/parseReceiptAI";
import {assignMailReceipt} from "@/lib/mailAssign";
import {sendPush} from "@/lib/push";
import {aiGuard} from "@/lib/aiGuard";
import {OWN_ID} from "@/lib/statement";
import {safeFetch} from "@/lib/safeFetch";
import {returnCheck} from "@/lib/returns";
import {isForeignCard,isOrderPickup} from "@/lib/receiptGuard";
import {cardList} from "@/lib/company";

export const runtime="nodejs";
export const maxDuration=60;

// Чеки з Gmail: скрипт у пошті власника (Google Apps Script) надсилає сюди листи магазинів по одному.
// Читаємо чек (картинка e-receipt або текст листа) → вирішуємо, в який розрахунок → mail_receipts → програма додає в Оплати.
const STORES:[RegExp,string][]=[[/flooranddecor/i,"Floor & Decor"],[/homedepot/i,"Home Depot"],[/menards/i,"Menards"],[/lowes/i,"Lowe's"]];
const SKIP=/(on its way|is ready|order'?s ready|ready for pickup|reminder|pick ?up complete|shipped|delivered|out for delivery|tell us|review|survey|rate your|cancel)/i;
const html2text=(h:string)=>h.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi," ").replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi,"\n").replace(/<[^>]+>/g," ")
  .replace(/&nbsp;|&zwnj;|&#8204;/g," ").replace(/&amp;/g,"&").replace(/&#36;|&dollar;/g,"$").replace(/&[a-z#0-9]+;/gi," ").replace(/[ \t]+/g," ").replace(/\n\s*\n+/g,"\n").trim();
const money=(n:number)=>(n<0?"−":"")+"$"+Math.abs(n).toFixed(2);

/** AI іноді «читає» банер як чек і вигадує зразок (2023 рік, картка 4321, № HD123456789, коди 1234…). Такий результат відкидаємо. */
function looksFake(p:{date?:string;receipt_no?:string;card_last4?:string;codes?:string;total?:unknown}|null|undefined){
  if(!p)return true;
  const d=new Date(String(p.date||""));
  if(!isNaN(d.getTime())){const days=(Date.now()-d.getTime())/864e5;if(days>120||days<-2)return true}
  const no=String(p.receipt_no||""),card=String(p.card_last4||""),codes=String(p.codes||"");
  if(/123456|987654|112233|000000/.test(no+" "+codes))return true;
  if(/^(1234|4321|0000|1111)$/.test(card))return true;
  return false;
}
export async function POST(req:NextRequest){
  try{
    const b=await req.json();
    const key=String(b?.key||"");
    if(!/^[0-9a-f-]{36}$/i.test(key))return NextResponse.json({error:"bad key"},{status:401});
    const {data:owner}=await supabaseAdmin.from("user_settings").select("user_id,company").eq("mail_key",key).maybeSingle();
    if(!owner)return NextResponse.json({error:"bad key"},{status:401});
    const userId=owner.user_id as string;
    const msgId=String(b?.id||"").slice(0,100);const from=String(b?.from||"");const subject=String(b?.subject||"").slice(0,300);const html=String(b?.html||"");
    if(!msgId)return NextResponse.json({error:"no id"},{status:400});
    const dry=b?.dry===true; // перевірка: прочитати й розкласти, нічого не записуючи
    const {data:seen}=dry?{data:null}:await supabaseAdmin.from("mail_receipts").select("id").eq("user_id",userId).eq("msg_id",msgId).maybeSingle();
    if(seen)return NextResponse.json({ok:true,dup:true});
    const store=STORES.find(([re])=>re.test(from))?.[1]||"";
    if(!store||SKIP.test(subject))return NextResponse.json({ok:true,skipped:"not a receipt"});
    if(!process.env.OPENAI_API_KEY)return NextResponse.json({error:"OPENAI_API_KEY missing"},{status:503});
    if(!dry){const _ai=await aiGuard(req,"receipts-mail",0.012,userId);if(!_ai.ok)return _ai.res}

    // 1) картинка чека в листі (Floor & Decor, Home Depot e-receipt)
    const img=[...html.matchAll(/<img[^>]+>/gi)].map(m=>m[0]).find(t=>/alt=["'][^"']*receipt/i.test(t)||/src=["'][^"']*receipt[^"']*\.(jpe?g|png)/i.test(t));
    const src=img?.match(/src=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g,"&");
    const pdfRaw=String(b?.pdf||"").replace(/\s+/g,"");
    const pdf=pdfRaw.length>200&&pdfRaw.length<5_000_000&&/^[A-Za-z0-9+/=]+$/.test(pdfRaw)?pdfRaw:"";
    let rec={date:"",store,items:"",amount:0,receiptNo:"",job:"",card:""};let codes="",full="",orig="";let photoPath="";let conf=0;
    if(src&&/^https:\/\//.test(src)){
      // картинка з листа: лише публічний https, лише зображення, до 8 МБ (захист від SSRF)
      const {buf,type:t0}=await safeFetch(src,{accept:/^image\/(jpe?g|png|webp|gif)/i});const type=t0.split(";")[0]||"image/jpeg";
      const p0=await parseReceiptAI(`data:${type};base64,${buf.toString("base64")}`);
      const p=looksFake(p0)?{...p0,total:0}:p0;
      rec={date:p.date,store:p.store||store,items:p.items,amount:Number(p.total)||0,receiptNo:p.receipt_no||"",job:p.job||"",card:String(p.card_last4||"").replace(/\D/g,"").slice(-4)};conf=p.confidence;codes=String(p.codes||"").slice(0,900);full=String(p.all_items||"").slice(0,600);orig=String((p as {orig_receipt_no?:string}).orig_receipt_no||"").slice(0,60);
      const id=crypto.randomUUID();photoPath=`${userId}/mail/${id}.jpg`;
      if(!dry){const up=await supabaseAdmin.storage.from("receipts").upload(photoPath,buf,{contentType:type,upsert:true});if(up.error)photoPath=""}
    }
    // картинка виявилась банером (Home Depot: «How do I get more…») — це не чек, пробуємо PDF і текст листа
    if(!rec.amount){photoPath="";codes="";full="";orig=""}
    const pp=!rec.amount&&pdf?await parseReceiptAI(`data:application/pdf;base64,${pdf}`):null;
    if(rec.amount){/* чек уже прочитано з картинки */}
    else if(pp&&Number(pp.total)&&!looksFake(pp)){
      const p=pp;
      // 2) чек у PDF-вкладенні (Home Depot: «your Home Depot receipt for # H…», eReceipt)
      rec={date:p.date,store:p.store||store,items:p.items,amount:Number(p.total)||0,receiptNo:p.receipt_no||"",job:p.job||"",card:String(p.card_last4||"").replace(/\D/g,"").slice(-4)};conf=p.confidence;codes=String(p.codes||"").slice(0,900);full=String(p.all_items||"").slice(0,600);orig=String((p as {orig_receipt_no?:string}).orig_receipt_no||"").slice(0,60);
    }else{
      // 3) текст листа (онлайн-замовлення, Menards, Lowe's)
      const p=await parseReceiptText(`From: ${from}\nSubject: ${subject}\n\n${html2text(html)}`);
      if(!p.is_receipt||!p.total||looksFake(p)){
        if(dry)return NextResponse.json({ok:true,dry:true,skipped:"not a receipt",parsed:p});
        await supabaseAdmin.from("mail_receipts").insert({user_id:userId,msg_id:msgId,store,subject,status:"skipped",reason:"не чек",payload:{}});
        return NextResponse.json({ok:true,skipped:"not a receipt"});
      }
      rec={date:p.date,store:p.store||store,items:p.items,amount:Number(p.total)||0,receiptNo:p.receipt_no||"",job:p.job||"",card:String(p.card_last4||"").replace(/\D/g,"").slice(-4)};conf=p.confidence;
    }
    // ↩ a store return is never filed automatically: the owner picks the project
    const rt=returnCheck({amount:rec.amount,origReceiptNo:orig},subject);const flipped=rt.amount!==rec.amount;rec.amount=rt.amount;
    const a=await assignMailReceipt(userId,{...rec,ret:rt.ret,codes,origReceiptNo:orig});
    // лист без суми (реклама магазину, «як отримати чек на пошту», картинка-банер) — це не чек
    if(!(Math.abs(Number(rec.amount)||0)>0)){
      if(dry)return NextResponse.json({ok:true,dry:true,skipped:"no amount"});
      await supabaseAdmin.from("mail_receipts").insert({user_id:userId,msg_id:msgId,store,subject,status:"skipped",reason:"нема суми — не чек",payload:{}});
      return NextResponse.json({ok:true,skipped:"no amount"});
    }
    const payload={id:crypto.randomUUID(),date:rec.date,store:rec.store,items:rec.items,amount:rec.amount,receiptNo:rec.receiptNo||undefined,card:rec.card||undefined,codes:codes||undefined,full:full||undefined,photoPath:photoPath||undefined,job:rec.job||undefined,readConf:conf,...(rt.ret?{ret:true}:{}),...(orig?{origReceiptNo:orig}:{})};
    // 🛡 сумнівний чек — лише на ручне підтвердження: схоже на prompt-injection, неймовірна сума, магазин не збігається з відправником
    const rawText=`${subject}\n${html2text(html).slice(0,20000)}`;
    const injection=/ignore (all |any )?(previous|prior|above) (instructions|rules)|system prompt|you are (now )?(an?|the) (ai|assistant)|set (the )?total to|assistant:|<\s*\/?\s*(system|instructions?)\s*>/i.test(rawText);
    const amt=Math.abs(Number(rec.amount)||0);
    const storeMismatch=!!store&&!!rec.store&&!new RegExp(store.split(/\W+/)[0]||"^$","i").test(String(rec.store));
    const suspicious=injection||amt>25000||storeMismatch;
    // goods of an already paid order handed over: not a purchase, never filed. A card that is not the owner's: the owner decides
    const pickup=!rt.ret&&isOrderPickup({store:store||rec.store,receiptNo:rec.receiptNo,card:rec.card});
    const foreign=isForeignCard(rec.card,cardList(String((owner.company as {cards?:string}|null)?.cards||"")));
    const status=a.dupOf||pickup?"skipped":a.sid&&(Number(conf)||0)>=0.6&&!suspicious&&!rt.ret&&!rt.doubt&&!foreign?"auto":"review";
    const reason=pickup&&!a.dupOf?"видача вже оплаченого замовлення — не покупка":[foreign?`💳 картка ****${rec.card} не твоя — можливо, платив клієнт`:"",rt.ret&&flipped?"у темі листа — повернення, тому сума з мінусом":"",rt.doubt?"⚠️ схоже на повернення, але сума з плюсом — перевір":"",a.reason].filter(Boolean).join(" · ");
    if(dry)return NextResponse.json({ok:true,dry:true,status,assign:a,receipt:payload});
    const {error}=await supabaseAdmin.from("mail_receipts").insert({user_id:userId,msg_id:msgId,store:rec.store,subject,payload,sid:pickup||foreign?null:a.sid,suggest:a.suggest,reason:suspicious?`⚠️ перевір вручну: ${[injection&&"підозрілий текст у листі",amt>25000&&"дуже велика сума",storeMismatch&&"магазин не збігається з відправником"].filter(Boolean).join(", ")}`:reason,confidence:a.confidence,status});
    if(error)throw error;
    if(status!=="skipped"){
      let where="";
      if(foreign)where="";
      else if(a.sid===OWN_ID)where="Мої витрати";
      else if(a.sid){const {data:st}=await supabaseAdmin.from("user_statements").select("statements").eq("user_id",userId).maybeSingle();const s=((st?.statements||[]) as any[]).find(x=>x.id===a.sid);where=s?.client||""}
      await sendPush(userId,{title:`${rt.ret?"↩ Повернення":"🧾"} ${rec.store} ${money(rec.amount)}`,body:rt.ret?`Куди зарахувати повернення?${reason?` Підказка: ${reason}`:""}`:status==="auto"?`→ ${where} (${a.reason})`:foreign?`Картка ****${rec.card} не твоя. Це твоя витрата?`:"Треба розібрати: куди цей чек?",url:"/?screen=pay"});
    }
    return NextResponse.json({ok:true,status,reason:a.reason});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Server error"},{status:500})}
}
