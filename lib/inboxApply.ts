import type {Statement} from "./statement";

// 👷 Записи помічників (worker_inbox) → проєкти в Оплатах. Без втрат і без подвоєння:
//  1) claim  — сервер видає записи «в роботу» на 10 хв (claimed_at), лише ще не додані;
//  2) apply  — додаємо в проєкти ІДЕМПОТЕНТНО (ключ запису = id з inbox), повторне додавання нічого не дублює;
//  3) save   — зберігаємо в акаунт (CAS) і ПЕРЕВІРЯЄМО, що записи справді там;
//  4) finish — лише підтверджені позначаємо доданими (applied_at); решту повертаємо (release).
// Зник інтернет / закрили програму / конфлікт CAS — записи лишаються недоданими й повернуться наступного разу.

export type InboxRow={id:string;token:string;worker:string;sid:string;kind:string;payload:any;created_at:string};
export type ApplyHelpers={newId:()=>string;today:()=>string;payer:(card:unknown,who:string)=>string|undefined;rateOf:(token:string)=>number;now?:()=>string};

const usDate=(d:string,today:()=>string)=>{const m=String(d||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[2]}/${m[3]}/${m[1]}`:today()};
const byDate=(a:{date:string},b:{date:string})=>String(a.date).localeCompare(String(b.date));
export const entryId=(r:InboxRow)=>r.kind==="hours"?r.id:String(r.payload?.id||r.id);

/** чи вже є запис у проєкті (за id) */
export function presentIn(list:Statement[],r:InboxRow):boolean{
  const s=list.find(x=>x.id===r.sid);if(!s)return false;const id=entryId(r);
  if(r.kind==="hours")return (s.workLog||[]).some(w=>w.id===id);
  if(r.kind==="receipt")return (s.receipts||[]).some(x=>x.id===id);
  if(r.kind==="photo")return (s.photos||[]).some(x=>x.id===id);
  return false;
}

/** додати записи в проєкти; повертає новий список, id доданих/вже наявних, і id без проєкту (лишаються в inbox) */
export function applyRows(list:Statement[],rows:InboxRow[],h:ApplyHelpers){
  let next=list.slice();const ready:string[]=[];const orphan:string[]=[];const sum:Record<string,{h:number;r:number;p:number}>={};
  const stamp=(h.now||(()=>new Date().toISOString()))();
  for(const it of rows){
    const s0=next.find(x=>x.id===it.sid);if(!s0){orphan.push(it.id);continue}
    if(!["hours","receipt","photo"].includes(it.kind)){orphan.push(it.id);continue}
    if(presentIn(next,it)){ready.push(it.id);continue}           // уже додано раніше (повтор після збою) — не дублюємо
    let s={...s0};const p=it.payload||{};const who=String(it.worker||"").trim();const id=entryId(it);
    sum[who]||={h:0,r:0,p:0};
    if(it.kind==="hours"){
      let crew=[...(s.crew||[])];let w=crew.find(c=>!c.self&&c.name.trim().toLowerCase()===who.toLowerCase());
      if(!w){w={id:h.newId(),name:who,rate:h.rateOf(it.token)};crew=[...crew,w]}
      s={...s,crew,workLog:[...(s.workLog||[]),{id,date:usDate(p.date,h.today),workerId:w.id,hours:Number(p.hours)||0,note:p.note||undefined,by:who,at:it.created_at}]};sum[who].h+=Number(p.hours)||0;
    }else if(it.kind==="receipt"){
      s={...s,receipts:[...(s.receipts||[]),{id,date:p.date||h.today(),store:p.store||"",items:p.items||"",amount:Number(p.amount)||0,photoPath:p.photoPath,receiptNo:p.receiptNo||undefined,card:p.card||undefined,codes:p.codes||undefined,full:p.full||undefined,paidBy:p.paidBy||h.payer(p.card,who),by:who,at:it.created_at}].sort(byDate)} as Statement;sum[who].r++;
    }else{
      s={...s,photos:[...(s.photos||[]),{id,path:p.path,date:usDate(p.date,h.today),by:who,note:p.note||undefined,at:it.created_at}]} as Statement;sum[who].p++;
    }
    next=next.map(x=>x.id===s.id?{...s,updatedAt:stamp}:x);ready.push(it.id);
  }
  return {next,ready,orphan,sum};
}

export type InboxDeps={
  claim:()=>Promise<InboxRow[]>;                 // записи, видані цьому пристрою (claimed_at), ще не додані
  current:()=>Statement[];                       // поточні проєкти на екрані
  save:(next:Statement[])=>Promise<boolean>;      // зберегти в акаунт; true лише якщо збережено без конфліктів
  cloud:()=>Promise<Statement[]|null>;           // свіжа копія з акаунта (перевірка)
  finish:(ids:string[])=>Promise<boolean>;       // applied_at = now() лише для підтверджених
  release:(ids:string[])=>Promise<void>;         // зняти claimed_at — запис повернеться в наступний раз
  helpers:ApplyHelpers;
};
export type InboxResult={applied:string[];returned:string[];orphan:string[];sum:Record<string,{h:number;r:number;p:number}>;error?:string};

export async function processInbox(d:InboxDeps):Promise<InboxResult>{
  const rows=await d.claim();
  if(!rows.length)return {applied:[],returned:[],orphan:[],sum:{}};
  const {next,ready,orphan,sum}=applyRows(d.current(),rows,d.helpers);
  const back=async(ids:string[],error:string)=>{if(ids.length)await d.release(ids).catch(()=>{});return {applied:[],returned:ids,orphan,sum,error}};
  let ok=false;
  try{ok=await d.save(next)}catch(e){return back(rows.map(r=>r.id),e instanceof Error?e.message:"save failed")}
  if(!ok)return back(rows.map(r=>r.id),"save not confirmed");
  // перевірка: у збереженій копії записи справді є
  let cloud:Statement[]|null=null;
  try{cloud=await d.cloud()}catch{cloud=null}
  if(!cloud)return back(rows.map(r=>r.id),"could not verify");
  const confirmed=rows.filter(r=>ready.includes(r.id)&&presentIn(cloud!,r)).map(r=>r.id);
  const missing=rows.filter(r=>!confirmed.includes(r.id)).map(r=>r.id);
  let finished=false;
  try{finished=confirmed.length?await d.finish(confirmed):true}catch{finished=false}
  // finish не вдався: записи вже в проєктах; наступна спроба побачить їх як «вже додані» й лише позначить
  if(!finished){await d.release(confirmed).catch(()=>{});return {applied:[],returned:[...confirmed,...missing],orphan,sum,error:"finish failed"}}
  if(missing.length)await d.release(missing).catch(()=>{});
  return {applied:confirmed,returned:missing,orphan,sum};
}
