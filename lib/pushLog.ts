import type {SupabaseClient} from "@supabase/supabase-js";

// 🧾 Журнал сповіщень власнику: що надіслано, коли і чи прийняв це сервер Apple/Google.
// Expo відповідає у два кроки: «квиток» одразу (Expo прийняв) і «розписка» за кілька хвилин (Apple прийняв або відмовив).
// Чи показав його сам iPhone (Не турбувати, зведення) — не повідомляє ніхто, тому найвищий статус тут «прийнято».
// Без нової таблиці: рядки app_secrets з ключем push:<користувач>:<час>:<випадкове> (таблицю читає лише сервер).
// Зберігаємо тільки заголовок, без тексту й без ключів пристроїв. 14 днів.
export type PushState="sent"|"accepted"|"failed"|"unknown";
export type PushDevice={kind:"iphone"|"web";state:PushState;/** Expo ticket id, until the receipt is read */ticket?:string;error?:string};
export type PushLogRow={at:string;title:string;devices:PushDevice[]};
type Db=Pick<SupabaseClient,"from">;
type Fetch=(url:string,init:RequestInit)=>Promise<{ok:boolean;json:()=>Promise<any>}>;
const KEEP_MS=14*864e5;
/** Expo keeps receipts for about a day; after that the outcome stays unknown */
const RECEIPT_MS=24*3600e3;
const RECEIPT_MIN_MS=60e3;
const short=(e:unknown)=>String(e||"").replace(/Expo(nent)?PushToken\[[^\]]*\]/g,"[token]").slice(0,80);

/** Expo's answer to one message */
export function ticketOf(t:any,httpOk=true):PushDevice{
  if(t?.status==="ok")return {kind:"iphone",state:"sent",...(t.id?{ticket:String(t.id)}:{})};
  if(t?.status==="error")return {kind:"iphone",state:"failed",error:short(t.details?.error||t.message)||"error"};
  return {kind:"iphone",state:httpOk?"unknown":"failed",error:"no answer"};
}
/** best effort: the log never breaks or delays the notification itself */
export async function logPush(db:Db,userId:string,title:string,devices:PushDevice[],now=Date.now()){
  try{
    const at=new Date(now).toISOString();
    const {error}=await db.from("app_secrets").insert({key:`push:${userId}:${at}:${crypto.randomUUID().slice(0,8)}`,value:{at,title:title.slice(0,140),devices}});
    if(error)console.error("push log not saved");
  }catch{/* not logged */}
}
/** every evening, for everyone: records older than 14 days go away. Only push:* keys — nothing else in that table is touched. */
export async function cleanPushLog(db:Db,now=Date.now()){
  const {error}=await db.from("app_secrets").delete().like("key","push:%").lt("created_at",new Date(now-KEEP_MS).toISOString());
  if(error)console.error("push log not cleaned");
}
/** the last notifications, newest first; reads the receipts that are ready and remembers them */
export async function recentPushes(db:Db,fetchFn:Fetch,userId:string,limit=15,now=Date.now()):Promise<PushLogRow[]|null>{
  const {data,error}=await db.from("app_secrets").select("key,value").like("key",`push:${userId}:%`).gte("created_at",new Date(now-KEEP_MS).toISOString()).order("created_at",{ascending:false}).limit(limit);
  if(error)return null;
  const rows=((data||[]) as {key:string;value:PushLogRow}[]).filter(r=>r.value&&Array.isArray(r.value.devices));
  const open=rows.filter(r=>r.value.devices.some(d=>d.state==="sent"&&d.ticket));
  const age=(r:{value:PushLogRow})=>now-Date.parse(r.value.at);
  const ask=open.filter(r=>age(r)>=RECEIPT_MIN_MS);
  const ids=ask.flatMap(r=>r.value.devices.flatMap(d=>d.state==="sent"&&d.ticket?[d.ticket]:[]));
  if(ids.length){
    let got:Record<string,any>|null=null;
    try{const r=await fetchFn("https://exp.host/--/api/v2/push/getReceipts",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({ids})});
      const j=r.ok?await r.json():null;got=j?.data&&typeof j.data==="object"?j.data:null}catch{/* next time */}
    for(const r of ask){
      let changed=false;
      const devices=r.value.devices.map((d):PushDevice=>{
        if(d.state!=="sent"||!d.ticket)return d;
        const rc=got?.[d.ticket];
        if(rc?.status==="ok"){changed=true;return {kind:d.kind,state:"accepted"}}
        if(rc?.status==="error"){changed=true;return {kind:d.kind,state:"failed",error:short(rc.details?.error||rc.message)||"error"}}
        if(got&&age(r)>RECEIPT_MS){changed=true;return {kind:d.kind,state:"unknown"}}
        return d});
      if(changed){r.value={...r.value,devices};try{await db.from("app_secrets").update({value:r.value}).eq("key",r.key)}catch{/* read again next time */}}
    }
  }
  return rows.map(r=>({...r.value,devices:r.value.devices.map(({ticket:_t,...d})=>{void _t;return d})}));
}
