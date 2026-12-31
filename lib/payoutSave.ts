import {merge3} from "./merge3";
import type {Payout,Statement} from "./statement";

// 💵 Виплата помічнику з Головної: одна сума розкладається по проєктах і записується рівно один раз.
//  • запис — лише через compare-and-swap (save_statements_cas): виплата лягає поверх СВІЖОЇ версії проєкту (merge3),
//    тож години, чеки й оплати з іншого пристрою не губляться;
//  • id кожної частини виплати створюється і запам'ятовується ДО відправки. Якщо відповідь загубилась, повторна спроба
//    йде з тими самими id: уже записане не дописується вдруге;
//  • нова виплата замість незавершеної СПЕРШУ «закриває» стару: проєкти старої отримують нову версію, тому її запізнілий
//    запит сервер відхилить як конфлікт. Поки це не підтверджено, стара лишається в пам'яті, а нова не починається;
//  • якщо частину виплати вже нема куди писати (проєкт видалили), решта дописується, виплата закривається з поясненням
//    і не блокує наступні.
export type PayPart={sid:string;workerId:string;amount:number;method?:string};
export type PayAttempt={/** one id per opened form: the same id on every retry */op:string;helper:string;amount:number;parts:PayPart[]};
export type PendingPayout={op:string;helper:string;amount:number;method:string;parts:(PayPart&{payout:Payout})[]};
export type PayoutDb={
  /** the account's projects now; null — could not read */
  read:()=>Promise<Statement[]|null>;
  /** save_statements_cas; error — no answer or a refusal (the outcome may be unknown) */
  cas:(changed:Statement[])=>Promise<{conflicts:string[];revs:Record<string,number>}|{error:string}>;
};
export type PayoutStore={get:()=>PendingPayout|null;set:(p:PendingPayout|null)=>void};
export type PayoutResult={/** true — the whole payout is in the account */ok:boolean;/** fresh projects for the screen */list?:Statement[];message?:string};
export type PayoutInput={db:PayoutDb;store:PayoutStore;/** the projects on the screen when the button was pressed */screen:Statement[];attempt:PayAttempt;
  newId:()=>string;today:()=>string;now?:()=>string};

const TRIES=5;
const norm=(s:string)=>String(s||"").trim().toLowerCase();
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const AGAIN="Натисни «Записати виплату» ще раз — двічі не запишеться.";
const sum=(l:{amount?:number}[])=>l.reduce((a,p)=>a+(Number(p.amount)||0),0);
const stampOf=(now?:()=>string)=>now?now():new Date().toISOString();
const J=(x:unknown)=>JSON.stringify(x);
const methodOf=(a:PayAttempt)=>a.parts[0]?.method||"";
const stored=(list:Statement[],p:{sid:string;payout:Payout})=>!!list.find(s=>s.id===p.sid)?.payouts?.some(x=>x.id===p.payout.id);
const seenOn=(list:Statement[],op:PendingPayout)=>op.parts.every(p=>stored(list,p));
const sameAttempt=(p:PendingPayout,a:PayAttempt)=>p.op===a.op&&p.helper===a.helper&&p.amount===a.amount&&p.method===methodOf(a);
/** payouts of this helper that are in the account but were not on the screen */
function unseen(cloud:Statement[],screen:Statement[],helper:string):Payout[]{
  const known=new Set(screen.flatMap(s=>(s.payouts||[]).map(p=>p.id)));
  return cloud.flatMap(s=>{const ids=new Set((s.crew||[]).filter(c=>!c.self&&norm(c.name)===norm(helper)).map(c=>c.id));
    return (s.payouts||[]).filter(p=>ids.has(p.workerId)&&!known.has(p.id))});
}
/** the project as it is in the account now + these payouts. The screen copy is the common ancestor of the three-way merge. */
export function withPayouts(base:Statement,cloud:Statement,add:Payout[],stamp:string):Statement{
  const put=(s:Statement):Statement=>({...s,payouts:[...(s.payouts||[]),...add],updatedAt:stamp});
  const merged=merge3(base,put(base),cloud);
  // the payout may add its own rows and nothing else; anything unexpected in the merge → put it straight onto the account's version
  const ids=new Set(add.map(p=>p.id));const rest=(merged.payouts||[]).filter(p=>!ids.has(p.id));
  const {payouts:_a,updatedAt:_b,...m}=merged;const {payouts:_c,updatedAt:_d,...c}=cloud;void _a;void _b;void _c;void _d;
  const keep=Object.keys(m).length===Object.keys(c).length&&Object.entries(c).every(([k,v])=>J((m as Record<string,unknown>)[k])===J(v));
  return keep&&J(rest)===J(cloud.payouts||[])&&(merged.payouts||[]).length===rest.length+add.length?merged:put(cloud);
}

export async function recordPayout(x:PayoutInput):Promise<PayoutResult>{
  const {db,store,screen,attempt}=x;const parts=attempt.parts.filter(p=>p.amount>0);
  if(!parts.length)return {ok:false,message:"Немає куди записати виплату."};
  let cloud=await db.read();
  if(!cloud)return {ok:false,message:"Немає зв'язку з акаунтом. "+AGAIN};
  const prev=store.get();
  if(prev&&sameAttempt(prev,attempt))return finish(x,prev,cloud,false);
  if(prev){
    let started=prev.parts.some(p=>stored(cloud!,p));
    if(!started){
      // nothing of the old payout is there: close it for good first. It stays remembered until every its project is fenced,
      // so a failure here (or a closed app) cannot leave its late request able to save.
      const f=await fence(x,prev.parts);
      if("error" in f)return {ok:false,...(f.list?{list:f.list}:{}),message:`Не вдалося закрити попередню незавершену виплату ${money(prev.amount)} (${prev.helper}): ${f.error}. Нову ще не записано. ${AGAIN}`};
      cloud=f.list;started=f.landed;
      if(!started)store.set(null);
    }
    if(started&&seenOn(cloud,prev)){
      // the answer was lost but the payout is there; a new one may go on only if the person already saw it
      store.set(null);
      if(prev.op===attempt.op||!seenOn(screen,prev))return {ok:false,list:cloud,message:`Попередня виплата ${money(prev.amount)} (${prev.helper}) уже записана. Перевір суму і, якщо треба, запиши нову.`};
    }else if(started){
      const r=await finish(x,prev,cloud,false);
      return r.ok?{ok:false,list:r.list,message:`Дописав попередню виплату ${money(prev.amount)} (${prev.helper}). Перевір суму і, якщо треба, запиши нову.`}:r;
    }
  }
  const other=unseen(cloud,screen,attempt.helper);
  if(other.length)return {ok:false,list:cloud,message:`На іншому пристрої вже записано ${money(sum(other))} для ${attempt.helper}. Оновив суми — перевір і натисни ще раз, якщо це інша виплата.`};
  const date=x.today();
  const op:PendingPayout={op:attempt.op,helper:attempt.helper,amount:attempt.amount,method:methodOf(attempt),
    parts:parts.map(p=>({...p,payout:{id:x.newId(),date,workerId:p.workerId,amount:p.amount,...(p.method?{method:p.method}:{})}}))};
  store.set(op); // before anything is sent
  return finish(x,op,cloud,true);
}

/** Gives the projects of these parts a new revision, so an earlier request that is still on its way is refused as a conflict.
 *  landed — some of the parts got into the account before that. The list is always read AFTER the last fence. */
async function fence({db,now}:PayoutInput,parts:PendingPayout["parts"]):Promise<{list:Statement[];landed:boolean}|{error:string;list?:Statement[]}>{
  const closed=new Set<string>();let list:Statement[]|undefined;
  for(let i=0;i<=TRIES;i++){
    const c=await db.read();if(!c)return {error:"немає зв'язку",list};
    list=c;
    if(parts.some(p=>stored(c,p)))return {list:c,landed:true};
    const open=c.filter(s=>!closed.has(s.id)&&parts.some(p=>p.sid===s.id));
    if(!open.length)return {list:c,landed:false};
    if(i===TRIES)break;
    const stamp=stampOf(now);
    const res=await db.cas(open.map(s=>({...s,updatedAt:stamp})));
    if("error" in res)return {error:res.error,list};
    for(const s of open)if(!res.conflicts.includes(s.id))closed.add(s.id);
  }
  return {error:"проєкт саме змінюють на іншому пристрої",list};
}

/** writes the parts that are not in the account yet; safe to repeat. fresh — nothing of this payout was sent before */
async function finish(x:PayoutInput,op:PendingPayout,first:Statement[],fresh:boolean):Promise<PayoutResult>{
  const {db,store,screen,now}=x;let cloud=first;
  const done=(list:Statement[]):PayoutResult=>{store.set(null);return {ok:true,list}};
  for(let i=0;i<TRIES;i++){
    if(i){const c=await db.read();if(!c)return {ok:false,message:"Немає зв'язку з акаунтом. "+AGAIN};cloud=c}
    const todo=op.parts.filter(p=>!stored(cloud,p));
    if(!todo.length)return done(cloud);
    // parts whose project or helper is gone can never be written
    const lost=todo.filter(p=>!cloud.find(c=>c.id===p.sid)?.crew?.some(c=>c.id===p.workerId));
    const none=todo.length===op.parts.length;
    if(lost.length&&(none||lost.length===todo.length)){
      // close the payout, or it would block every later one; first make sure that no request of it can still save
      if(!(fresh&&!i)){
        const f=await fence(x,todo);
        if("error" in f)return {ok:false,...(f.list?{list:f.list}:{}),message:`Не вдалося закрити незавершену виплату ${money(op.amount)} (${op.helper}): ${f.error}. ${AGAIN}`};
        cloud=f.list;if(f.landed)continue;
      }
      store.set(null);
      if(none)return {ok:false,list:cloud,message:`Виплату ${money(op.amount)} (${op.helper}) не записано: проєкт або помічника змінили на іншому пристрої. Оновив дані — перевір і запиши ще раз.`};
      const got=op.parts.filter(p=>!todo.includes(p));
      return {ok:false,list:cloud,message:`Виплата ${money(op.amount)} (${op.helper}): записано ${money(sum(got))}, а ${money(sum(lost))} — ні, бо проєкт або помічника видалили. Перевір суми; решту, якщо треба, запиши окремою виплатою.`};
    }
    const write=todo.filter(p=>!lost.includes(p));const stamp=stampOf(now);
    const changed=[...new Set(write.map(p=>p.sid))].map(sid=>{const c=cloud.find(s=>s.id===sid)!;
      return withPayouts(screen.find(s=>s.id===sid)||c,c,write.filter(p=>p.sid===sid).map(p=>p.payout),stamp)});
    const res=await db.cas(changed);
    if("error" in res){
      // unknown outcome: the request may have been saved even though the answer never came
      const c=await db.read();
      if(c&&seenOn(c,op))return done(c);
      return {ok:false,...(c?{list:c}:{}),message:`Не вдалося підтвердити запис (${res.error}). ${AGAIN}`};
    }
    if(!res.conflicts.length&&!lost.length){
      const by=new Map(changed.map(s=>[s.id,{...s,rev:res.revs[s.id]??s.rev}]));
      return done(cloud.map(s=>by.get(s.id)||s));
    }
  }
  return {ok:false,list:cloud,message:"Проєкт саме змінюють на іншому пристрої. "+AGAIN};
}

/** the unfinished payout is kept on this device, so a retry after closing the app uses the same ids */
export function deviceStore(userId:string,ls:Pick<Storage,"getItem"|"setItem"|"removeItem">|null):PayoutStore{
  const key=`qc_payout_pending:${userId}`;let mem:PendingPayout|null=null;
  const saved=()=>{try{const p=JSON.parse(ls?.getItem(key)||"null");return p&&typeof p.op==="string"&&Array.isArray(p.parts)?p as PendingPayout:null}catch{return null}};
  return {
    get:()=>mem||saved(),
    // another tab may have its own unfinished payout there: only our own record is removed
    set(p){const was=mem||saved();mem=p;try{if(p)ls?.setItem(key,J(p));else if(saved()?.op===was?.op)ls?.removeItem(key)}catch{/* private mode: memory only */}},
  };
}
