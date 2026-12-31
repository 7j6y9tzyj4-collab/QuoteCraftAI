import type {Statement} from "./statement";

// 👷 Записи помічників (worker_inbox) → проєкти в Оплатах. Без втрат і без подвоєння:
//  1) claim  — сервер видає записи «в роботу» на 10 хв з унікальним claim_id, лише ще не додані;
//  2) apply  — додаємо в проєкти ІДЕМПОТЕНТНО: кожен запис несе поле inbox = id рядка worker_inbox (унікальний ключ);
//  3) save   — зберігаємо в акаунт (CAS) і перевіряємо, що записи справді там;
//  4) finish — сервер позначає доданими лише рядки СВОГО резервування (claim_id) і лише якщо запис є в user_statements
//              (у тій самій транзакції); решту повертаємо (release лише свого claim_id).
// Зник інтернет / закрили програму / конфлікт CAS — записи лишаються недоданими й повернуться наступного разу.

export type InboxRow={id:string;token:string;worker:string;sid:string;kind:string;payload:any;created_at:string};
export type ApplyHelpers={newId:()=>string;today:()=>string;payer:(card:unknown,who:string)=>string|undefined;rateOf:(token:string)=>number;now?:()=>string};

const usDate=(d:string,today:()=>string)=>{const m=String(d||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[2]}/${m[3]}/${m[1]}`:today()};
const byDate=(a:{date:string},b:{date:string})=>String(a.date).localeCompare(String(b.date));
const listOf=(s:Statement,kind:string):{id:string;inbox?:string}[]=>kind==="hours"?(s.workLog||[]):kind==="receipt"?(s.receipts||[]):(s.photos||[]);

/** чи вже є запис у проєкті: ЛИШЕ за унікальним id рядка inbox (поле "inbox"), не за payload.id */
export function presentIn(list:Statement[],r:InboxRow):boolean{
  const s=list.find(x=>x.id===r.sid);if(!s)return false;
  return listOf(s,r.kind).some(x=>x.inbox===r.id);
}
/** id нового запису в проєкті: для чека/фото — id від помічника, якщо він вільний у цьому проєкті; інакше id рядка inbox (унікальний) */
export function entryIdFor(s:Statement,r:InboxRow):string{
  if(r.kind==="hours")return r.id;
  const want=String(r.payload?.id||"");
  return want&&!listOf(s,r.kind).some(x=>x.id===want)?want:r.id;
}

/** додати записи в проєкти; повертає новий список, id доданих/вже наявних, і id без проєкту (лишаються в inbox) */
export function applyRows(list:Statement[],rows:InboxRow[],h:ApplyHelpers){
  let next=list.slice();const ready:string[]=[];const orphan:string[]=[];const sum:Record<string,{h:number;r:number;p:number}>={};
  const stamp=(h.now||(()=>new Date().toISOString()))();
  for(const it of rows){
    const s0=next.find(x=>x.id===it.sid);if(!s0){orphan.push(it.id);continue}
    if(!["hours","receipt","photo"].includes(it.kind)){orphan.push(it.id);continue}
    // GPS hours at an address with several projects and no choice yet: wait until the owner picks the project
    if(it.kind==="hours"&&Array.isArray((it.payload as {pick?:unknown}|null)?.pick)&&((it.payload as {pick:unknown[]}).pick.length>1)){orphan.push(it.id);continue}
    if(presentIn(next,it)){ready.push(it.id);continue}           // уже додано раніше (повтор після збою) — не дублюємо
    let s={...s0};const p=it.payload||{};const who=String(it.worker||"").trim();const id=entryIdFor(s0,it);const inbox=it.id;
    sum[who]||={h:0,r:0,p:0};
    if(it.kind==="hours"){
      let crew=[...(s.crew||[])];
      // the owner's own GPS hours (written by the server with payload.self) go to "Me" — never to a helper with that name
      let w=p.self===true?crew.find(c=>c.self):crew.find(c=>!c.self&&c.name.trim().toLowerCase()===who.toLowerCase());
      if(!w){w=p.self===true?{id:h.newId(),name:"Я",rate:0,self:true}:{id:h.newId(),name:who,rate:h.rateOf(it.token)};crew=[...crew,w]}
      s={...s,crew,workLog:[...(s.workLog||[]),{id,inbox,date:usDate(p.date,h.today),workerId:w.id,hours:Number(p.hours)||0,note:p.note||undefined,by:who,at:it.created_at}]};sum[who].h+=Number(p.hours)||0;
    }else if(it.kind==="receipt"){
      s={...s,receipts:[...(s.receipts||[]),{id,inbox,date:p.date||h.today(),store:p.store||"",items:p.items||"",amount:Number(p.amount)||0,photoPath:p.photoPath,receiptNo:p.receiptNo||undefined,card:p.card||undefined,codes:p.codes||undefined,full:p.full||undefined,paidBy:p.paidBy||h.payer(p.card,who),by:who,at:it.created_at}].sort(byDate)} as Statement;sum[who].r++;
    }else{
      s={...s,photos:[...(s.photos||[]),{id,inbox,path:p.path,date:usDate(p.date,h.today),by:who,note:p.note||undefined,at:it.created_at}]} as Statement;sum[who].p++;
    }
    next=next.map(x=>x.id===s.id?{...s,updatedAt:stamp}:x);ready.push(it.id);
  }
  return {next,ready,orphan,sum};
}

/** Saving to the account failed: take back what was added on this device only. Otherwise it would reach the account later, with some
 *  other save, even if the record has been cancelled meanwhile. `inAccount` — the last known state of the account: what is
 *  already there stays. The record itself is still in the inbox and is added again next time under the same id. */
export function withoutUnsaved(list:Statement[],inAccount:Statement[],ids:string[]):Statement[]{
  const want=new Set(ids);
  const has=new Set(inAccount.flatMap(s=>["hours","receipt","photo"].flatMap(k=>listOf(s,k).map(x=>x.inbox||""))));
  const drop=(x:{inbox?:string})=>!!x.inbox&&want.has(x.inbox)&&!has.has(x.inbox);
  return list.map(s=>["hours","receipt","photo"].some(k=>listOf(s,k).some(drop))
    ?{...s,...(s.workLog?{workLog:s.workLog.filter(x=>!drop(x))}:{}),receipts:(s.receipts||[]).filter(x=>!drop(x)),...(s.photos?{photos:s.photos.filter(x=>!drop(x))}:{})} as Statement:s);
}

export type InboxDeps={
  claim:()=>Promise<{claimId:string|null;rows:InboxRow[]}>;   // резервування з унікальним claim_id (лише ще не додані записи)
  current:()=>Statement[];                                      // поточні проєкти на екрані
  save:(next:Statement[])=>Promise<boolean>;                     // зберегти в акаунт; true лише якщо збережено без конфліктів
  cloud:()=>Promise<Statement[]|null>;                          // свіжа копія з акаунта (перевірка)
  finish:(claimId:string,ids:string[])=>Promise<string[]>;      // сервер позначає додані: лише своє резервування і лише якщо запис є в акаунті
  release:(claimId:string,ids:string[])=>Promise<void>;         // зняти своє резервування — запис повернеться наступного разу
  helpers:ApplyHelpers;
};
export type InboxResult={applied:string[];returned:string[];orphan:string[];sum:Record<string,{h:number;r:number;p:number}>;error?:string};

export async function processInbox(d:InboxDeps):Promise<InboxResult>{
  const {claimId,rows}=await d.claim();
  if(!rows.length||!claimId)return {applied:[],returned:[],orphan:[],sum:{}};
  const {next,ready,orphan,sum}=applyRows(d.current(),rows,d.helpers);
  const back=async(ids:string[],error:string)=>{if(ids.length)await d.release(claimId,ids).catch(()=>{});return {applied:[],returned:ids,orphan,sum,error}};
  let ok=false;
  try{ok=await d.save(next)}catch(e){return back(rows.map(r=>r.id),e instanceof Error?e.message:"save failed")}
  if(!ok)return back(rows.map(r=>r.id),"save not confirmed");
  // перевірка на клієнті (сервер перевіряє ще раз у тій самій транзакції, що й позначає)
  let cloud:Statement[]|null=null;
  try{cloud=await d.cloud()}catch{cloud=null}
  if(!cloud)return back(rows.map(r=>r.id),"could not verify");
  const confirmed=rows.filter(r=>ready.includes(r.id)&&presentIn(cloud!,r)).map(r=>r.id);
  let finished:string[]=[];
  try{finished=confirmed.length?await d.finish(claimId,confirmed):[]}
  catch{await d.release(claimId,confirmed).catch(()=>{});return {applied:[],returned:rows.map(r=>r.id),orphan,sum,error:"finish failed"}}
  const notDone=rows.map(r=>r.id).filter(id=>!finished.includes(id));
  if(notDone.length)await d.release(claimId,notDone).catch(()=>{});
  return {applied:finished,returned:notDone.filter(id=>!orphan.includes(id)),orphan,sum,...(notDone.some(id=>confirmed.includes(id))?{error:"finish refused"}:{})};
}
