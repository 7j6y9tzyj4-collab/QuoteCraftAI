import webpush from "web-push";
import {supabaseAdmin} from "./supabaseAdmin";
import {logPush,ticketOf,type PushDevice} from "./pushLog";

// Push-сповіщення на телефон власника (Web Push; iPhone — коли QuoteMaister додано на головний екран).
// Ключі VAPID генеруються один раз і лежать у таблиці app_secrets (читає лише сервер).
let cached:{publicKey:string;privateKey:string}|null=null;

export async function vapidKeys(){
  if(cached)return cached;
  if(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY)return cached={publicKey:process.env.VAPID_PUBLIC_KEY,privateKey:process.env.VAPID_PRIVATE_KEY};
  const read=async()=>{
    const {data}=await supabaseAdmin.from("app_secrets").select("value").eq("key","vapid").maybeSingle();
    return data?.value as {publicKey:string;privateKey:string}|undefined;
  };
  let v=await read();
  if(!v){
    const k=webpush.generateVAPIDKeys();
    await supabaseAdmin.from("app_secrets").upsert({key:"vapid",value:k},{onConflict:"key",ignoreDuplicates:true});
    v=await read();
  }
  if(!v)throw new Error("VAPID keys unavailable");
  return cached=v;
}

export type PushMsg={title:string;body:string;url?:string;tag?:string};

/** Надіслати на всі пристрої власника. Помилки не ламають основну дію. */
export async function sendPush(userId:string,msg:PushMsg){
  try{
    const {data:subs}=await supabaseAdmin.from("push_subs").select("endpoint,sub").eq("user_id",userId);
    if(!subs?.length){await logPush(supabaseAdmin,userId,msg.title,[]);return 0}
    const devices:PushDevice[]=[];
    const url=msg.url||"/?screen=pay";
    let sent=0;
    // застосунок QuoteMaister на iPhone (APNs через Expo): підписка виду {expo:"ExponentPushToken[…]"}
    const expo=subs.filter((s:any)=>s.sub?.expo);
    if(expo.length){
      try{
        const r=await fetch("https://exp.host/--/api/v2/push/send",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},
          body:JSON.stringify(expo.map((s:any)=>({to:s.sub.expo,title:msg.title,body:msg.body,sound:"default",data:{url}})))});
        const j=await r.json().catch(()=>null);
        const res:any[]=Array.isArray(j?.data)?j.data:[];
        devices.push(...expo.map((_:any,i:number)=>ticketOf(res[i],r.ok)));
        await Promise.all(expo.map(async(s:any,i:number)=>{
          const t=res[i];
          if(t?.status==="ok")sent++;
          else if(t?.details?.error==="DeviceNotRegistered")await supabaseAdmin.from("push_subs").delete().eq("endpoint",s.endpoint);
        }));
      }catch{while(devices.length<expo.length)devices.push(ticketOf(null))}
    }
    const web=subs.filter((s:any)=>!s.sub?.expo);
    if(!web.length){await logPush(supabaseAdmin,userId,msg.title,devices);return sent}
    const k=await vapidKeys();
    webpush.setVapidDetails("https://quotecraftai-app.vercel.app",k.publicKey,k.privateKey);
    const payload=JSON.stringify({title:msg.title,body:msg.body,url,tag:msg.tag});
    await Promise.all(web.map(async(s:any)=>{
      try{await webpush.sendNotification(s.sub,payload,{TTL:60*60*24});sent++;devices.push({kind:"web",state:"accepted"})}
      catch(e:any){devices.push({kind:"web",state:"failed",error:String(e?.statusCode||"no answer")});if(e?.statusCode===404||e?.statusCode===410)await supabaseAdmin.from("push_subs").delete().eq("endpoint",s.endpoint)}
    }));
    await logPush(supabaseAdmin,userId,msg.title,devices);
    return sent;
  }catch{return 0}
}

/** Назва проєкту (клієнт) для тексту сповіщення. */
export async function statementTitle(userId:string,sid:string){
  try{
    const {data}=await supabaseAdmin.from("user_statements").select("statements").eq("user_id",userId).maybeSingle();
    const s=((data?.statements||[]) as any[]).find(x=>x?.id===sid);
    return s?String(s.client||s.project||"").trim():"";
  }catch{return ""}
}

/** 👷 сповіщення помічнику на його iPhone (токен Expo з його посилання). Помилки не ламають основну дію. */
export async function sendWorkerPush(expoToken:string|null|undefined,msg:PushMsg){
  if(!expoToken||!/^Expo(nent)?PushToken\[/.test(expoToken))return;
  try{await fetch("https://exp.host/--/api/v2/push/send",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify([{to:expoToken,title:msg.title,body:msg.body,sound:"default",data:{url:msg.url||""}}])})}catch{/* ігноруємо */}
}
