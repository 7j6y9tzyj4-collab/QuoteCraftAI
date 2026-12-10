import {rateOk} from "@/lib/rateLimit";
import {deviceHash} from "@/lib/geoCheck";
import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {loadLink} from "@/lib/workerView";
import {parseReceiptAI} from "@/lib/parseReceiptAI";
import {sendPush,statementTitle} from "@/lib/push";
import {aiGuard} from "@/lib/aiGuard";
import {findDuplicate} from "@/lib/receiptBatch";
import {payerFor,type Statement} from "@/lib/statement";
import {cardList} from "@/lib/company";
import {geocode,distM,distText} from "@/lib/geo";
import {workerView} from "@/lib/workerView";
import {shopKind,splitShop,shopList,shopAdd,shopToggle,shopDel,shopClearDone} from "@/lib/shop";

export const runtime="nodejs";
export const maxDuration=60;

// Помічник за своїм посиланням: години, чек (AI читає), фото роботи → worker_inbox (власник забирає в Оплати).
const BUCKET="receipts";
const okPhoto=(p:string)=>p.length<=800000&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(p);
const toBuf=(p:string)=>Buffer.from(p.split(",")[1],"base64");
const isoToday=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});

export async function POST(req:NextRequest){
  try{
    const b=await req.json();
    const link=await loadLink(String(b?.token||""));
    if(!link)return NextResponse.json({error:"Посилання не дійсне. Попроси нове."},{status:404});
    // 🔔 токен сповіщень з iPhone помічника (застосунок QuoteMaister) — щоб йому приходило «Ти на об'єкті»
    if(b?.action==="push_token"){const tok=String(b.expoToken||"");if(!/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,80}\]$/.test(tok))return NextResponse.json({error:"Bad token"},{status:400});
      // це телефон власника (відкрив перегляд «як бачить помічник») — не записуємо, інакше сповіщення помічника йдуть власнику
      const {data:own}=await supabaseAdmin.from("push_subs").select("endpoint").eq("user_id",link.user_id).eq("endpoint","expo:"+tok).limit(1);
      if((own||[]).length)return NextResponse.json({ok:true,ignored:"owner device"});
      // той самий телефон уже прив'язаний до помічника іншого власника — не переприв'язуємо
      const {data:other}=await supabaseAdmin.from("worker_links").select("token").eq("expo_token",tok).neq("user_id",link.user_id).limit(1);
      if((other||[]).length)return NextResponse.json({error:"Device is linked to another account"},{status:409});
      // push-токен прив'язаний до того самого телефона, що й GPS: якщо посилання вже має свій телефон,
      // змінити токен може лише він (чужий, хто дізнався посилання, не перехопить сповіщення помічника)
      const dev=deviceHash(b?.device);
      if(!(await rateOk(`push:${link.token}`,10,3600)))return NextResponse.json({error:"too many"},{status:429});
      const {data:me,error:me_e}=await supabaseAdmin.from("worker_links").select("geo_device,expo_token").eq("token",link.token).maybeSingle();
      if(me_e)return NextResponse.json({error:"try again"},{status:503});
      let bound=(me as {geo_device?:string|null}|null)?.geo_device||null;
      const curTok=(me as {expo_token?:string|null}|null)?.expo_token||null;
      if(!bound&&!dev&&curTok&&curTok!==tok&&process.env.PUSH_REQUIRE_DEVICE==="1")return NextResponse.json({error:"device required"},{status:403});
      if(!bound&&dev){const {data:won,error:be}=await supabaseAdmin.rpc("bind_geo_device",{p_token:link.token,p_device_hash:dev});if(be)return NextResponse.json({error:"try again"},{status:503});bound=(won as string|null)||null}
      // той самий токен повторно — нічого не міняє; новий токен — лише з прив'язаного телефона
      if(bound&&dev!==bound&&curTok!==tok)return NextResponse.json({error:"device mismatch"},{status:403});
      // один телефон — одне посилання цього власника: знімаємо токен з інших його посилань
      await supabaseAdmin.from("worker_links").update({expo_token:null}).eq("expo_token",tok).eq("user_id",link.user_id).neq("token",link.token);
      await supabaseAdmin.from("worker_links").update({expo_token:tok}).eq("token",link.token);return NextResponse.json({ok:true})}
    // 📍 стан автоматичного обліку в застосунку помічника: злетів доступ «Завжди» → пуш власнику
    if(b?.action==="geo_status"){
      const st=String(b.status||"").slice(0,20);
      const {data:prev}=await supabaseAdmin.from("worker_links").select("geo_status").eq("token",link.token).maybeSingle();
      const was=(prev as any)?.geo_status||"";
      await supabaseAdmin.from("worker_links").update({geo_status:st,geo_status_at:new Date().toISOString()}).eq("token",link.token);
      if(st==="no-permission"&&was!=="no-permission")await sendPush(link.user_id,{title:`👷 ${link.worker}`,body:"⚠️ У нього вимкнено доступ до місця «Завжди» — години самі не рахуватимуться. Попроси: Settings → QuoteMaister → Location → Always.",url:"/?screen=pay"});
      else if(st==="on"&&was==="no-permission")await sendPush(link.user_id,{title:`👷 ${link.worker}`,body:"✅ Автоматичний облік годин знову працює.",url:"/?screen=pay"});
      return NextResponse.json({ok:true});
    }
    // ⏸ перерва між змінами (виїжджав з об'єкта): помічник каже, рахувати її чи ні
    if(b?.action==="gap_answer"){
      const {data:g}=await supabaseAdmin.from("worker_gaps").select("*").eq("id",String(b.id||"")).eq("token",link.token).is("answer",null).maybeSingle();
      if(!g)return NextResponse.json({ok:true,ignored:true});
      const count=!!b.count;const why=String(b.why||"").slice(0,60);
      const tmz=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
      const min=(new Date((g as any).to_at).getTime()-new Date((g as any).from_at).getTime())/60e3;
      await supabaseAdmin.from("worker_gaps").update({answer:count?"count":"skip"}).eq("id",(g as any).id);
      const gt=await statementTitle(link.user_id,(g as any).sid);
      if(count){
        const hours=Math.max(0.25,Math.round(min/15)/4);
        const date=new Date((g as any).from_at).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
        await supabaseAdmin.from("worker_inbox").insert({token:link.token,user_id:link.user_id,worker:link.worker,sid:(g as any).sid,kind:"hours",payload:{date,hours,note:`🛒 Поза об'єктом ${tmz((g as any).from_at)}–${tmz((g as any).to_at)}${why?` · ${why}`:" · за матеріалом / по роботі"}`,gap:(g as any).id}});
        await sendPush(link.user_id,{title:`👷 ${link.worker}${gt?` · ${gt}`:""}`,body:`🛒 Перерва ${tmz((g as any).from_at)}–${tmz((g as any).to_at)} (${Math.round(min)} хв) — каже, по роботі: +${hours} год на підтвердження`,url:`/?screen=pay&sid=${encodeURIComponent((g as any).sid)}`});
      }
      return NextResponse.json({ok:true});
    }
    const sid=String(b?.sid||"");
    if(!link.projects.includes(sid))return NextResponse.json({error:"Немає доступу до цього проєкту."},{status:403});
    const base={token:link.token,user_id:link.user_id,worker:link.worker,sid};
    const id=crypto.randomUUID();
    // сповіщення власнику на телефон
    const notify=async(text:string,tab?:string)=>{const t=await statementTitle(link.user_id,sid);await sendPush(link.user_id,{title:`👷 ${link.worker}${t?` · ${t}`:""}`,body:text,url:`/?screen=pay&sid=${encodeURIComponent(sid)}${tab?`&tab=${tab}`:""}`})};
    if(String(b.action||"").startsWith("shop_")){
      const u=link.user_id;const kind=shopKind(b.kind);
      if(b.action==="shop_add"){
        const text=String(b.text||"").slice(0,1500);
        const ok=text.length<25||(await aiGuard(req,"shop-list",0.001,u)).ok;
        const items=ok?await splitShop(text,kind):text.split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
        await shopAdd(u,sid,items,link.worker,kind);
        if(items.length)await notify(`${kind==="punch"?"✅ Доробки:":"🛒 Треба купити:"} ${items.slice(0,6).join(", ")}${items.length>6?` … (+${items.length-6})`:""}`,kind==="punch"?"crew":"shop");
      }
      else if(b.action==="shop_toggle"){await shopToggle(u,String(b.id),!!b.done,sid,kind);
        if(kind==="punch"&&b.done&&b.text)await notify(`✅ Зробив доробку: ${String(b.text).slice(0,100)}`)}
      else if(b.action==="shop_del")await shopDel(u,String(b.id),sid,kind);
      else if(b.action==="shop_clear")await shopClearDone(u,sid,kind);
      return NextResponse.json({items:await shopList(u,sid,kind)});
    }
    // 📍 Годинник з GPS: «Почав роботу» / «Закінчив» → години самі йдуть у вхідні власника
    if(b.action==="clock_in"||b.action==="clock_out"){
      const num=(x:unknown)=>{const v=Number(x);return Number.isFinite(v)?v:null};
      const lat=num(b.lat),lng=num(b.lng),acc=num(b.acc);const here=lat!=null&&lng!=null?{lat,lng}:null;
      const {data:openRows}=await supabaseAdmin.from("worker_shifts").select("*").eq("token",link.token).is("end_at",null).order("start_at",{ascending:false}).limit(1);
      let open=(openRows||[])[0] as any;
      // ⏰ забута зміна (понад 14 год): на «Почав роботу» закриваємо її з 0 год і просимо власника вписати години
      if(b.action==="clock_in"&&open&&(Date.now()-new Date(open.start_at).getTime())/3600e3>14){
        await supabaseAdmin.from("worker_shifts").update({end_at:new Date().toISOString(),hours:0}).eq("id",open.id).is("end_at",null);
        const ot=await statementTitle(link.user_id,open.sid);
        await sendPush(link.user_id,{title:`👷 ${link.worker}${ot?` · ${ot}`:""}`,body:`⚠️ Не закрив зміну від ${new Date(open.start_at).toLocaleString("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"})} — закрив з 0 год. Впиши, скільки він реально працював.`,url:`/?screen=pay&sid=${encodeURIComponent(open.sid)}`});
        open=null;
      }
      const tm=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
      if(b.action==="clock_in"){
        if(open)return NextResponse.json({error:open.sid===sid?"Зміна вже йде — натисни «Закінчив роботу».":"Спершу закінчи зміну на іншому об'єкті."},{status:400});
        let site:{lat:number;lng:number}|null=null;
        try{const v=await workerView(link);const addr=v.projects.find(x=>x.sid===sid)?.address||"";site=await geocode(addr)}catch{}
        const dist=here&&site?Math.round(distM(here,site)):null;
        const {data:row,error}=await supabaseAdmin.from("worker_shifts").insert({token:link.token,user_id:link.user_id,sid,worker:link.worker,start_lat:lat,start_lng:lng,start_acc:acc,start_dist_m:dist,site_lat:site?.lat??null,site_lng:site?.lng??null}).select("id,start_at").single();
        if(error&&(error as any).code==="23505")return NextResponse.json({error:"Зміна вже йде — онови сторінку."},{status:400});
        if(error)throw error;
        await notify(`▶ Почав роботу о ${tm(row.start_at)}${here?(dist!=null?` · 📍 ${distText(dist)}${dist>250?" ⚠️":""}`:" · 📍 GPS є"):" · ⚠️ без GPS"}`);
        return NextResponse.json({ok:true,shift:{id:row.id,sid,start:row.start_at,dist}});
      }
      if(!open)return NextResponse.json({error:"Зміну не почато."},{status:400});
      if(open.sid!==sid)return NextResponse.json({error:"Зміна йде на іншому об'єкті."},{status:400});
      const end=new Date();const raw=(end.getTime()-new Date(open.start_at).getTime())/3600e3;
      const lunch=b.lunch?0.5:0;
      let hours=Math.round(Math.max(0,raw-lunch)*4)/4;
      if(b.hours!=null&&b.hours!==""){hours=Math.round((Number(b.hours)||0)*4)/4}
      else if(raw>14)return NextResponse.json({error:"Зміна довша за 14 год — мабуть, забув натиснути «Закінчив». Впиши, скільки годин реально працював.",needHours:true},{status:400});
      if(!(hours>0&&hours<=16))return NextResponse.json({error:"Вкажи години від 0.25 до 16."},{status:400});
      const site=open.site_lat!=null?{lat:open.site_lat,lng:open.site_lng}:null;
      const dist=here&&site?Math.round(distM(here,site)):null;
      const date=new Date(open.start_at).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
      const gps=[open.start_dist_m!=null?`прийшов ${distText(open.start_dist_m)}`:open.start_lat!=null?"прийшов з GPS":"прийшов без GPS",dist!=null?`пішов ${distText(dist)}`:here?"пішов з GPS":"пішов без GPS"].join(", ");
      const far=(open.start_dist_m??0)>250||(dist??0)>250;
      const noteTxt=`📍 ${tm(open.start_at)}–${tm(end.toISOString())}${lunch?" −30 хв обід":""}${b.hours!=null&&b.hours!==""?" (години вписав сам)":""} · ${gps}${far?" ⚠️":""}${b.note?` · ${String(b.note).slice(0,120)}`:""}`;
      // одна транзакція: закрити зміну + один запис годин; повторне/паралельне закриття (GPS чи друге натискання) нічого не дублює
      const {data:closed,error}=await supabaseAdmin.rpc("close_shift",{p_shift:open.id,p_end:end.toISOString(),p_hours:hours,p_inbox:{date,hours,note:noteTxt.slice(0,240)}});
      if(error)throw error;
      if(!closed)return NextResponse.json({ok:true,already:true});
      await supabaseAdmin.from("worker_shifts").update({end_lat:lat,end_lng:lng,end_acc:acc,end_dist_m:dist}).eq("id",open.id);
      await notify(`⏹ Закінчив: ${hours} год (${tm(open.start_at)}–${tm(end.toISOString())})${far?" · ⚠️ GPS далеко від об'єкта":""}`);
      return NextResponse.json({ok:true,hours});
    }
    if(b.action==="hours"){
      const hours=Math.round((Number(b.hours)||0)*4)/4;
      if(!(hours>0&&hours<=16))return NextResponse.json({error:"Вкажи години від 0.25 до 16."},{status:400});
      const date=/^\d{4}-\d{2}-\d{2}$/.test(String(b.date))?String(b.date):isoToday();
      const {error}=await supabaseAdmin.from("worker_inbox").insert({...base,kind:"hours",payload:{date,hours,note:String(b.note||"").slice(0,200)}});
      if(error)throw error;
      await notify(`⏱ Записав ${hours} год за ${date.slice(5).replace("-","/")}${b.note?` — ${String(b.note).slice(0,80)}`:""}`);
      return NextResponse.json({ok:true});
    }
    // 🧾 Чек у 2 кроки: receipt_scan — фото + AI + перевірка дубліката (нічого ще не додано);
    // receipt_confirm — помічник перевірив суму й натиснув «Додати»; receipt_cancel — прибрати фото.
    if(b.action==="receipt_scan"){
      const photo=String(b.photo||"");
      if(!okPhoto(photo))return NextResponse.json({error:"Фото не підходить (JPEG/PNG до ~0.8 МБ)."},{status:400});
      const path=`${link.user_id}/${sid}/${id}.jpg`;
      const up=await supabaseAdmin.storage.from(BUCKET).upload(path,toBuf(photo),{contentType:"image/jpeg",upsert:true});
      if(up.error)throw up.error;
      let r={date:"",store:"",items:"",total:0,receipt_no:"",confidence:0};
      try{if(process.env.OPENAI_API_KEY&&(await aiGuard(req,"worker-receipt",0.008,link.user_id)).ok)r=await parseReceiptAI(photo)}catch{/* без суми — впише вручну */}
      const {data:cs}=await supabaseAdmin.from("user_settings").select("company").eq("user_id",link.user_id).maybeSingle();
      const card=String((r as any).card_last4||"").replace(/\D/g,"").slice(-4);
      const biz=cardList(String((cs as any)?.company?.cards||""));
      const draft={id,date:r.date||isoToday(),store:r.store||"",items:r.items||"",amount:Number(r.total)||0,receiptNo:r.receipt_no||"",photoPath:path,confidence:r.confidence,card,codes:String((r as any).codes||"").slice(0,900)||undefined,full:String((r as any).all_items||"").slice(0,600)||undefined,
        paidBy:card&&biz.includes(card)?"biz":card?link.worker:""};
      // дублікати: у всіх проєктах власника + чеки, що вже чекають у вхідних
      let dup="";
      if(draft.amount){
        const [{data:st},{data:pend}]=await Promise.all([
          supabaseAdmin.from("user_statements").select("statements").eq("user_id",link.user_id).maybeSingle(),
          supabaseAdmin.from("worker_inbox").select("sid,payload").eq("user_id",link.user_id).eq("kind","receipt").is("applied_at",null),
        ]);
        for(const s0 of ((st as any)?.statements||[]) as Statement[]){const m=findDuplicate(draft,s0.receipts||[]);if(m){dup=`${m.date} · ${m.store||"чек"} · $${(Number(m.amount)||0).toFixed(2)} — ${s0.own?"«Мої витрати»":`проєкт «${s0.client||""}${s0.project?` — ${s0.project}`:""}»`}`;break}}
        if(!dup)for(const i of (pend||[]) as any[]){if(findDuplicate(draft,[i.payload])){dup=`${i.payload?.date} · ${i.payload?.store||"чек"} · $${(Number(i.payload?.amount)||0).toFixed(2)} — вже надісланий, чекає перевірки`;break}}
      }
      return NextResponse.json({ok:true,draft,dup});
    }
    if(b.action==="receipt_confirm"){
      const d=b.draft||{};
      const path=String(d.photoPath||"");
      if(!path.startsWith(`${link.user_id}/${sid}/`)||!/^[0-9a-f-]{36}$/i.test(String(d.id||"")))return NextResponse.json({error:"Чек не знайдено, сфотографуй ще раз."},{status:400});
      const payload={id:String(d.id),date:String(d.date||isoToday()).slice(0,20),store:String(d.store||"").slice(0,80),items:String(d.items||"").slice(0,500),amount:Math.round((Number(d.amount)||0)*100)/100,receiptNo:String(d.receiptNo||"").slice(0,40),photoPath:path,confidence:Number(d.confidence)||0,card:String(d.card||"").replace(/\D/g,"").slice(-4),paidBy:d.paidBy==="biz"?"biz":d.paidBy===link.worker?link.worker:""};
      const {error}=await supabaseAdmin.from("worker_inbox").insert({...base,kind:"receipt",payload});
      if(error)throw error;
      await notify(`🧾 Додав чек${payload.store?` ${payload.store}`:""}${payload.amount?` $${payload.amount.toFixed(2)}`:""}${payload.paidBy===link.worker?" · 💳 платив своєю карткою":payload.paidBy==="biz"?" · 💼 бізнес-картка":""}${b.dupOk?" (каже, що це не дубль)":""}`);
      return NextResponse.json({ok:true,receipt:payload});
    }
    // помічник позначає, чим платив за свій чек: своєю карткою (повернути) чи бізнес-карткою
    if(b.action==="receipt_payer"){
      const rid=String(b.id||"");const pb=b.paidBy==="biz"?"biz":link.worker;
      const {data:pend}=await supabaseAdmin.from("worker_inbox").select("id,payload").eq("token",link.token).eq("sid",sid).eq("kind","receipt").is("applied_at",null);
      const row=((pend||[]) as any[]).find(i=>String(i.payload?.id)===rid);
      if(row){await supabaseAdmin.from("worker_inbox").update({payload:{...row.payload,paidBy:pb}}).eq("id",row.id);return NextResponse.json({ok:true})}
      const {data:st}=await supabaseAdmin.from("user_statements").select("statements").eq("user_id",link.user_id).maybeSingle();
      const list=(((st as any)?.statements)||[]) as Statement[];
      const si=list.findIndex(x=>x.id===sid);const ri=si<0?-1:(list[si].receipts||[]).findIndex(r=>r.id===rid);
      if(ri<0)return NextResponse.json({error:"Чек не знайдено."},{status:404});
      const rc=list[si].receipts[ri];
      if(String(rc.by||"").trim().toLowerCase()!==link.worker.trim().toLowerCase())return NextResponse.json({error:"Можна змінювати тільки свої чеки."},{status:403});
      const {error}=await supabaseAdmin.rpc("set_receipt_payer",{p_user:link.user_id,p_sid:sid,p_rid:rid,p_paid:pb});
      if(error)throw error;
      if(pb!=="biz")await notify(`💳 Позначив чек ${rc.store||""} $${(Number(rc.amount)||0).toFixed(2)} як оплачений своєю карткою — повернути`);
      return NextResponse.json({ok:true});
    }
    if(b.action==="receipt_photo"){
      // фото власного чека (підписане посилання на годину)
      const rid=String(b.id||"");let path="";
      const {data:pend}=await supabaseAdmin.from("worker_inbox").select("payload").eq("token",link.token).eq("sid",sid).eq("kind","receipt").is("applied_at",null);
      const row=((pend||[]) as any[]).find(i=>String(i.payload?.id)===rid);
      if(row)path=String(row.payload?.photoPath||"");
      else{
        const {data:st}=await supabaseAdmin.from("user_statements").select("statements").eq("user_id",link.user_id).maybeSingle();
        const rc=((((st as any)?.statements)||[]) as Statement[]).find(x=>x.id===sid)?.receipts.find(r=>r.id===rid);
        if(rc&&String(rc.by||"").trim().toLowerCase()===link.worker.trim().toLowerCase())path=String(rc.photoPath||"");
      }
      if(!path||!path.startsWith(`${link.user_id}/`))return NextResponse.json({error:"Фото чека немає."},{status:404});
      const {data:su}=await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path,86400);
      return NextResponse.json({url:su?.signedUrl||""});
    }
    if(b.action==="receipt_cancel"){
      const path=String(b.photoPath||"");
      if(path.startsWith(`${link.user_id}/${sid}/`)&&!path.includes("/photos/"))await supabaseAdmin.storage.from(BUCKET).remove([path]);
      return NextResponse.json({ok:true});
    }
    if(b.action==="receipt"||b.action==="photo"){
      const photo=String(b.photo||"");
      if(!okPhoto(photo))return NextResponse.json({error:"Фото не підходить (JPEG/PNG до ~0.8 МБ)."},{status:400});
      const path=b.action==="receipt"?`${link.user_id}/${sid}/${id}.jpg`:`${link.user_id}/${sid}/photos/${id}.jpg`;
      const up=await supabaseAdmin.storage.from(BUCKET).upload(path,toBuf(photo),{contentType:"image/jpeg",upsert:true});
      if(up.error)throw up.error;
      if(b.action==="photo"){
        const {error}=await supabaseAdmin.from("worker_inbox").insert({...base,kind:"photo",payload:{id,path,date:isoToday(),note:String(b.note||"").slice(0,200)}});
        if(error)throw error;
        await notify(`📷 Додав фото роботи${b.note?` — ${String(b.note).slice(0,80)}`:""}`);
        return NextResponse.json({ok:true});
      }
      let r={date:"",store:"",items:"",total:0,receipt_no:"",confidence:0};
      try{if(process.env.OPENAI_API_KEY&&(await aiGuard(req,"worker-receipt",0.008,link.user_id)).ok)r=await parseReceiptAI(photo)}catch{/* збережемо фото без суми */}
      const payload={id,date:r.date||isoToday(),store:r.store||"",items:r.items||"",amount:Number(r.total)||0,receiptNo:r.receipt_no||"",photoPath:path,confidence:r.confidence,codes:String((r as any).codes||"").slice(0,900)||undefined,full:String((r as any).all_items||"").slice(0,600)||undefined};
      const {error}=await supabaseAdmin.from("worker_inbox").insert({...base,kind:"receipt",payload});
      if(error)throw error;
      await notify(`🧾 Додав чек${payload.store?` ${payload.store}`:""}${payload.amount?` $${payload.amount.toFixed(2)}`:""} — перевір суму`);
      return NextResponse.json({ok:true,receipt:payload});
    }
    return NextResponse.json({error:"Невідома дія"},{status:400});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Server error"},{status:500})}
}
