import {normDate} from "./receiptBatch";
// Розрахунок з клієнтом: робота + матеріали за чеками − оплати = залишок.
export type StatementLine={id:string;description:string;amount:number;/** the owner ticked this work as finished (ISO); display only, see lib/workDone */done?:string};
/** `path` — the full image, `thumb` — a small copy for the list (storage bucket "receipts", the owner's folder) */
export type ProjectCover={path:string;thumb?:string;kind:"photo"|"render";at:string;/** the work photo it was made from (kind photo) */photoId?:string};
export type Receipt={id:string;/** id запису помічника (worker_inbox), з якого чек прийшов — ключ ідемпотентності */inbox?:string;date:string;store:string;items:string;amount:number;
  /** шлях у Supabase Storage (bucket receipts) */ photoPath?:string;
  /** запасний варіант без акаунта: маленька копія фото */ photoData?:string;
  /** номер чека (Receipt #, Order #) — для пошуку дублікатів */ receiptNo?:string;
  /** останні 4 цифри картки з чека */ card?:string;
  /** артикули/штрих-коди рядків чека через пробіл — пошук «де я це купив» */ codes?:string;
  /** усі товари чека (повніший перелік, ніж items) — пошук «де я це купив» */ full?:string;
  /** хто платив: "biz" — бізнес-картка власника; ім'я помічника — його власні гроші (треба повернути); "other" — готівка/інше; порожньо — невідомо */ paidBy?:string;
  /** відбиток зображення — той самий файл двічі не додаємо */ hash?:string;
  /** для «Мої витрати»: Інструменти / Матеріали / Витратні / Інше */ category?:string;
  /** хто додав (помічник за посиланням) */ by?:string;
  /** коли додав помічник (ISO) — для позначки «нове» */ at?:string;
  /** звідки: "mail" — прийшов з пошти */ src?:string;
  /** чому чек саме тут (назва роботи на чеку / за графіком / AI / вручну) */ why?:string;
  /** "return" — повернення в магазин (сума мінусова); "deposit" — застава (оренда траку, тара), що має повернутись — не йде в рахунок і витрати */
  kind?:"return"|"deposit";
  /** повернення: id чека, з якого повертали */ of?:string;
  /** депозит: коли гроші повернулись (дата) */ back?:string};
/** сума чека для підрахунків: депозит (застава) не є витратою */
export const recAmt=(r:Receipt)=>r.kind==="deposit"?0:(Number(r.amount)||0);
/** депозити, що ще не повернулись */
export const pendingDeposits=(s:Statement)=>(s.receipts||[]).filter(r=>r.kind==="deposit"&&!r.back);
/** a rate in force from a day on ("" = from the very beginning) */
/** a step of the rate history; `id` makes independent changes from two devices merge (merge3 merges by id) */
export type RateStep={id?:string;from:string;rate:number};
export const stepId=(from:string)=>`rs:${from||"base"}`;
export type CrewMember={id:string;name:string;rate:number;/** rate history by date: hours are paid at the rate in force on their day */rateHistory?:RateStep[];/** the planning team member this person is (settings), for plan vs fact */teamId?:string;/** це я — мої години рахуються, але не входять у витрати на помічників */self?:boolean};
export type WorkEntry={id:string;/** rate fixed for this entry (overrides the rate history) */rate?:number;/** id запису помічника (worker_inbox) */inbox?:string;date:string;workerId:string;hours:number;/** фіксована доплата в $ (не години): трак, бензин, премія — додається до зарплати помічника */amount?:number;note?:string;/** хто записав (помічник за посиланням); нема — записав власник */by?:string;at?:string};
/** запис від помічника, доданий за останні 36 год */
export const isFresh=(x:{by?:string;at?:string})=>!!x.by&&!!x.at&&Date.now()-new Date(x.at).getTime()<36*3600e3;
export type Payout={id:string;date:string;workerId:string;amount:number;/** як виплатив: Zelle / Cash / Check / … */method?:string};
export const PAYOUT_METHODS=["Zelle","Cash","Check","Card","Other"];
export type StatusKey="planned"|"approval"|"active"|"paused"|"waiting"|"done";
export type Payment={id:string;date:string;amount:number;method:string};
/** рішення клієнта: питання → відповідь; history — що було до того, як передумав */
export type Decision={id:string;question:string;answer:string;date:string;history?:{answer:string;date:string}[]};
export type ScheduleStep={id:string;label:string;amount:number;due?:string};
/** a discount on the project (not a labor line): reduces labor only, never materials or the purchasing fee.
 *  kind — how it was set: "balance" closed the remaining balance, "amount" a sum, "percent" a share of labor (pct). */
export type Discount={id:string;date:string;amount:number;kind:"balance"|"amount"|"percent";pct?:number;/** owner-only note; the client never sees it */reason?:string};
export type Statement={
  /** незмінний id клієнта з user_clients (ім'я може змінитися) */ clientId?:string;
  /** версія проєкту на сервері (optimistic locking) */ rev?:number;
  id:string;
  client:string;
  project:string;
  labor:StatementLine[];
  receipts:Receipt[];
  payments:Payment[];
  notes:string;
  updatedAt:string;
  /** з якого естімейту (посилання клієнту /q/<token>) */
  quoteToken?:string;
  /** з якого збереженого естімейту калькулятора (план/факт); "none" — не прив'язувати */
  calcId?:string;
  /** плата за закупівлю й доставку матеріалів: відсоток від матеріалів у рахунку (0/нема — не береться) */
  matFee?:number;
  /** години роботи — щоб рахувати реальну $/год */
  hours?:number;
  /** «Мої витрати»: мої інструменти й матеріали для роботи (не клієнтський розрахунок) */
  own?:boolean;
  /** графік оплат: депозит / етапи / фінал */
  schedule?:ScheduleStep[];
  decisions?:Decision[];
  /** знижки проєкту (окремо від рядків роботи) */
  discounts?:Discount[];
  /** доплати (change orders) */
  changes?:import("./changeOrder").ChangeOrder[];
  /** статус проєкту, вибраний вручну; нема — рахується автоматично */
  status?:StatusKey;
  /** команда проєкту: я і помічники, зі ставкою $/год */
  crew?:CrewMember[];
  /** облік годин по людях */
  workLog?:WorkEntry[];
  /** виплати помічникам */
  payouts?:Payout[];
  /** фото роботи (від мене або помічника за посиланням) */
  photos?:{id:string;/** id запису помічника (worker_inbox) */inbox?:string;path:string;date:string;by?:string;note?:string;at?:string}[];
  /** project cover: a chosen work photo or an AI visualization of the finished job (owner-only) */
/** 📍 times the owner chose this project as the active GPS project at its address (history; the latest choice ≤ an event wins) */ gpsPicks?:string[];
  /** 📍 days (YYYY-MM-DD, Chicago) this project was marked as worked on; two or more at one address → the owner divides the day's GPS hours */
  gpsDays?:string[];
    cover?:ProjectCover;
  /** матеріали в рахунку: "receipts" — клієнт платить рівно за чеками (за замовчуванням);
   *  "estimate" — фіксовано за естімейтом (matPlan): більше — доплата клієнту, менше — різниця моя;
   *  "included" — ціна «під ключ»: матеріали вже в ціні роботи, клієнту не додаються, чеки — мої витрати */
  matMode?:"receipts"|"estimate"|"included";
  matPlan?:number;
  /** коли попросив клієнта про відгук у Google */
  reviewAsked?:string;
  /** як зайти на об’єкт: код гаража/воріт, де ключ, кого набрати — бачу я і помічник, клієнт не бачить */
  access?:string;
  /** the owner switched online card payment off for this project: the client invoice shows no "Pay by card" button */
  noCard?:boolean;
  /** бюджет годин на всю бригаду, заданий вручну; нема — рахується з роботи за цільовою ціною години */
  hoursPlan?:number;
  /** when the owner set hoursPlan (ISO) — a plan counts as a plan only if it existed before the work */
  hoursPlanAt?:string;
  /** the client sees the finished work (stages and sums) on his page; off until the owner turns it on */ doneShown?:boolean;
  /** «Сплатити зараз»: скільки просимо зараз (amount); base — скільки вже було оплачено в момент запиту (наступні оплати зменшують цю суму) */
  dueNow?:{amount:number;base:number;at?:string};
};

export const DEFAULT_STATEMENT_NOTES="Copies of all store receipts are available on request. Payment can be made in cash, by check, or via Zelle. Thank you!";

export const newStatement=():Statement=>({
  id:crypto.randomUUID(),client:"",project:"",
  labor:[{id:crypto.randomUUID(),description:"Agreed work (per estimate)",amount:0}],
  receipts:[],payments:[],notes:DEFAULT_STATEMENT_NOTES,updatedAt:new Date().toISOString(),
});

const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
export function statementTotals(s:Statement){
  // laborLines — the labor lines as listed; discount — project discounts, never more than that labor; labor — after the discount
  const laborLines=r2(s.labor.reduce((a,l)=>a+(Number(l.amount)||0),0));
  const discount=r2(Math.min(Math.max(0,laborLines),Math.max(0,(s.discounts||[]).reduce((a,d)=>a+(Number(d.amount)||0),0))));
  const labor=r2(laborLines-discount);
  // receipts — реально витрачено за чеками; materials — скільки матеріалів у рахунку клієнту
  const receipts=r2(s.receipts.reduce((a,r)=>a+recAmt(r),0));
  const plan=r2(Number(s.matPlan)||0);const fixed=s.matMode==="estimate"&&plan>0&&!s.own;
  const included=s.matMode==="included"&&!s.own;
  const materials=included?0:fixed?Math.max(plan,receipts):receipts;
  // плата за закупівлю й доставку: відсоток від матеріалів, які платить клієнт (не для «під ключ» і не для моїх витрат)
  const matFeePct=!s.own&&!included?Math.max(0,Math.min(50,Number(s.matFee)||0)):0;
  const matFee=r2(Math.max(0,materials)*matFeePct/100);
  const total=r2(labor+materials+matFee);
  const paid=r2(s.payments.reduce((a,p)=>a+(Number(p.amount)||0),0));
  // matKeep: на скільки матеріали змінюють мій заробіток (+ дешевше за естімейт; − при «під ключ» усі чеки — мої; + плата за закупівлю)
  const matKeep=r2((included?-receipts:fixed?Math.max(0,plan-receipts):0)+matFee);
  return {labor,laborLines,discount,materials,receipts,fixed,included,matPlan:fixed?plan:0,matOver:fixed?r2(Math.max(0,receipts-plan)):0,matKeep,matFee,matFeePct,total,paid,balance:r2(total-paid)};
}

// ---- Мої витрати (інструменти й матеріали для себе) ----
export const OWN_ID="own-expenses";
export const OWN_CATS=["Інструменти","Матеріали","Витратні","Інше"] as const;
export const newOwnStatement=():Statement=>({id:OWN_ID,client:"Мої витрати",project:"Інструменти й матеріали для роботи",labor:[],receipts:[],payments:[],notes:"",updatedAt:new Date().toISOString(),own:true});
// здогадка категорії з переліку покупок (можна змінити вручну)
const TOOL=/\b(drill|driver|saw|blade|bit|bits|grinder|sander|level|ladder|tool|tools|knife|trowel|float|mixer|vacuum|vac|battery|charger|clamp|hammer|wrench|plier|pliers|chisel|tape measure|laser|wet saw|multi.?tool|oscillating|nailer|stapler|compressor|bucket)\b/i;
const CONSUMABLE=/\b(gloves|tape|bag|bags|sponge|rag|mask|respirator|sandpaper|plastic sheet|drop cloth|cleaner|wipes|glue)\b/i;
export function guessOwnCategory(items:string):string{
  if(TOOL.test(items||""))return "Інструменти";
  if(CONSUMABLE.test(items||""))return "Витратні";
  return "Матеріали";
}

// ---- статус проєкту: автоматично за залишком, але можна змінити вручну ----
export const STATUS_META:Record<StatusKey,{label:string;color:string;bg:string}>={
  planned:{label:"Заплановано",color:"#6941c6",bg:"#f4f3ff"},
  approval:{label:"Очікує погодження",color:"#175cd3",bg:"#eff8ff"},
  active:{label:"В роботі",color:"#b54708",bg:"#fffaeb"},
  paused:{label:"На паузі",color:"#475467",bg:"#f2f4f7"},
  waiting:{label:"Чекаю оплату",color:"#175cd3",bg:"#eff8ff"},
  done:{label:"Завершено",color:"#067647",bg:"#ecfdf3"},
};
/** set by hand only: the work is not going on now (paused, or the client has not approved yet) */
export const onHold=(k:StatusKey)=>k==="paused"||k==="approval";
/** авто: старт у графіку ще попереду — «Заплановано»; залишок 0 і оплата була — «Завершено», інакше «В роботі»; ручний вибір має пріоритет */
export function statementStatus(s:Statement,upcomingStart?:string):StatusKey{
  if(s.status&&STATUS_META[s.status])return s.status;
  if(upcomingStart)return "planned";
  const t=statementTotals(s);
  return t.total>0&&t.paid>0&&t.balance<=0.005?"done":"active";
}

// ---- команда: години, нараховано, виплачено, винен ----
export type CrewRow={id:string;name:string;rate:number;self:boolean;hours:number;accrued:number;paid:number;owed:number;/** чеки, оплачені його карткою — повернути */reimb:number};
export function crewSummary(s:Statement){
  const crew=s.crew||[];
  const rows:CrewRow[]=crew.map(c=>{
    const mine=(s.workLog||[]).filter(w=>w.workerId===c.id);
    const hours=r2(mine.reduce((a,w)=>a+(Number(w.hours)||0),0));
    const extra=r2(mine.reduce((a,w)=>a+(Number(w.amount)||0),0));
    // each entry at the rate in force on its day (rate history), so a later raise does not reprice past hours
    const accrued=r2(mine.reduce((a,w)=>a+(Number(w.hours)||0)*rateOn(c,w.date,w),0)+extra);
    const paid=r2((s.payouts||[]).filter(p=>p.workerId===c.id).reduce((a,p)=>a+(Number(p.amount)||0),0));
    const reimb=c.self?0:r2(s.receipts.filter(r=>r.paidBy&&r.paidBy.trim().toLowerCase()===String(c.name||"").trim().toLowerCase()).reduce((a,r)=>a+(Number(r.amount)||0),0));
    return {id:c.id,name:c.name,rate:currentRate(c),self:!!c.self,hours,accrued,paid,reimb,owed:r2(accrued+reimb-paid)};
  });
  const sum=(k:"hours"|"accrued"|"paid"|"owed")=>r2(rows.reduce((a,r)=>a+r[k],0));
  const helpers=rows.filter(r=>!r.self);
  const cost=r2(helpers.reduce((a,r)=>a+r.accrued,0));
  return {rows,hours:sum("hours"),accrued:sum("accrued"),paid:sum("paid"),owed:sum("owed"),cost,helperOwed:r2(helpers.reduce((a,r)=>a+r.owed,0))};
}

// «Я» у команді проєкту — це власник: якщо ім'я «Я»/«Me», а позначку self забули, ставимо її.
const ME_RE=/^\s*(я|me|i|myself)\s*$/i;
export function normalizeCrew(list:Statement[]):{list:Statement[];changed:boolean}{
  let changed=false;
  const out=list.map(s=>{
    if(!s.crew?.some(c=>!c.self&&ME_RE.test(c.name||"")))return s;
    changed=true;
    return {...s,crew:s.crew.map(c=>!c.self&&ME_RE.test(c.name||"")?{...c,self:true,rate:0}:c)};
  });
  return {list:out,changed};
}

// $/год по роботі: робота (без чеків) ÷ години (облік команди або поле «Годин роботи»)
export function jobRate(s:Statement){
  const labor=statementTotals(s).labor; // after project discounts
  const logged=r2((s.workLog||[]).reduce((a,w)=>a+(Number(w.hours)||0),0));
  const hours=logged>0?logged:Number(s.hours)||0;
  return {labor,hours,rate:hours>0?r2(labor/hours):0};
}

// 💰 Прибуток по проєкту: робота за контрактом − праця помічників (чеки клієнт оплачує окремо, тому не впливають).
export function profitOf(s:Statement){
  const t=statementTotals(s);const crew=crewSummary(s);
  const labor=t.labor,cost=crew.cost,profit=r2(labor+t.matKeep-cost);
  const base=labor+t.matKeep;const margin=base>0?Math.round(profit/base*100):null;
  const helperHours=r2(crew.rows.filter(r=>!r.self).reduce((a,r)=>a+r.hours,0));
  const myHours=r2(crew.rows.filter(r=>r.self).reduce((a,r)=>a+r.hours,0));
  /** скільки виходить на годину моєї роботи (прибуток ÷ мої години) */
  const perHour=myHours>0?Math.round(profit/myHours*100)/100:null;
  return {myHours,perHour,labor,cost,profit,margin,helperHours,matKeep:t.matKeep,matFee:t.matFee,low:margin!==null&&cost>0&&margin<25,cash:r2(t.paid-t.receipts-cost)};
}

/** скільки я заробляю з години помічника: проєкт приносить (робота ÷ усі години) за годину, помічник коштує свою ставку — різниця моя.
 *  Працює, коли записані години всіх (і мої теж); інакше ціна години проєкту завищена. */
export function helperMargins(s:Statement){
  const t=statementTotals(s);const crew=crewSummary(s);
  const base=t.labor+t.matKeep;const hours=crew.hours;
  if(!(base>0)||!(hours>0))return null;
  const perHour=r2(base/hours);
  const rows=crew.rows.filter(r=>!r.self&&r.hours>0).map(r=>{
    const brings=r2(perHour*r.hours);const keep=r2(brings-r.accrued);
    return {name:r.name,hours:r.hours,cost:r.accrued,costHour:r2(r.accrued/r.hours),brings,keep,keepHour:r2(keep/r.hours)};
  });
  if(!rows.length)return null;
  const myHours=r2(crew.rows.filter(r=>r.self).reduce((x,r)=>x+r.hours,0));
  return {perHour,rows,myHours};
}

/** цільова ціна години бригади, з якої рахується бюджет годин */
export const TARGET_HOUR=95; // $95/год на двох: моя година $50 + година помічника $45 ($35 йому + $10 мені) → $47.50 за людино-годину
export const TARGET_PERSON_HOUR=TARGET_HOUR/2;
/** ⏱ бюджет годин: скільки годин бригади «вміщається» в ціну роботи і скільки вже витрачено */
/** estimatePlan — planned man-hours of the estimate the project came from (used when the project has no budget of its own) */
export function hoursBudget(s:Statement,estimatePlan?:number|null){
  if(s.own)return null;
  const t=statementTotals(s);const base=t.labor+Math.max(0,t.matKeep);
  const manual=Number(s.hoursPlan)>0;const fromEstimate=!manual&&Number(estimatePlan)>0;
  const plan=manual?r2(Number(s.hoursPlan)):fromEstimate?r2(Number(estimatePlan)):Math.round(base/TARGET_PERSON_HOUR); // людино-години (години кожного складаються)
  if(!(plan>0))return null;
  const used=crewSummary(s).hours;
  const pct=Math.round(used/plan*100);
  /** скільки зараз виходить за годину і скільки вийде, якщо вкластися в план */
  // на двох за годину: показуємо, коли вже є що рахувати (≥25% бюджету), інакше цифра безглуздо велика
  const perHour=used>0&&used/plan>=0.25?r2(base/used*2):null;
  return {plan,used,left:r2(plan-used),pct,manual,fromEstimate,perHour,level:(pct>=100?"over":pct>=80?"warn":"ok") as "over"|"warn"|"ok"};
}

/** хто платив за чек: бізнес-картка власника → "biz"; інша картка й чек додав помічник → помічник; інша картка, додав власник → "" (уточнити) */
export function payerFor(card:string|undefined,by:string|undefined,biz:string[]):string|undefined{
  const c=String(card||"").trim();
  if(c&&biz.includes(c))return "biz";
  if(by)return c?by:"";       // помічник додав, картка не бізнесова → платив він; картка не прочиталась → уточнити
  return c?"":undefined;      // власник додав чек з чужою карткою — уточнити; без картки — як раніше (вважаємо бізнес)
}

/** скільки клієнт має заплатити зараз: «Сплатити зараз» мінус те, що вже прийшло після запиту; без запиту — весь залишок */
export function dueNowOf(s:Statement,t=statementTotals(s)):{now:number;partial:boolean}{
  const bal=Math.max(0,t.balance);
  if(!s.dueNow||!(Number(s.dueNow.amount)>0))return {now:r2(bal),partial:false};
  const left=Math.max(0,Number(s.dueNow.amount)-Math.max(0,t.paid-(Number(s.dueNow.base)||0)));
  const now=r2(Math.min(left,bal));
  return {now,partial:now<bal-0.005};
}


/** the amount a new discount would take, by its kind; never more than the labor still left after earlier discounts.
 *  "balance" — exactly what is still owed (0 when nothing is owed). */
export function discountAmount(s:Statement,kind:Discount["kind"],value:number):number{
  const t=statementTotals(s);
  const room=Math.max(0,t.labor);
  const want=kind==="balance"?Math.max(0,t.balance):kind==="percent"?t.laborLines*Math.max(0,Number(value)||0)/100:Math.max(0,Number(value)||0);
  return r2(Math.min(want,room));
}


// ---- helper rates by date (PR C1) ----
/** any date form the app accepts ("12/16/2026", "12/16/26", "12.16.2026", "2026-12-16") → "2026-12-16"; "" when unknown */
export function isoDay(d:string|undefined|null):string{return normDate(String(d||""))}
/** the rate in force today (a scheduled raise counts from its day, whatever the saved snapshot says) */
export const currentRate=(c:CrewMember|undefined)=>rateOn(c,new Date().toLocaleDateString("sv-SE",{timeZone:"America/Chicago"}));
/** the rate for hours on a day: the entry's own fixed rate, else the step of the history in force that day, else the member's rate */
export function rateOn(c:CrewMember|undefined,date:string,entry?:{rate?:number}):number{
  if(entry&&typeof entry.rate==="number"&&Number.isFinite(entry.rate)&&entry.rate>=0)return entry.rate;
  if(!c)return 0;
  const steps=(c.rateHistory||[]).filter(x=>x&&Number.isFinite(Number(x.rate))).slice().sort((a,b)=>String(a.from).localeCompare(String(b.from)));
  if(!steps.length)return Number(c.rate)||0;
  const d=isoDay(date);let r=Number(steps[0].rate)||0;
  for(const st of steps)if(!st.from||(d&&st.from<=d))r=Number(st.rate)||0;
  return r;
}
/** hours with no rate ever chosen: before the first effective step when the owner's starting rate was unset ($0 seed),
 *  or a member without history whose rate is $0. An explicit $0 change (with a date) or an entry's own rate is a set rate. */
export function isUnsetRate(c:CrewMember|undefined,date:string,entry?:{rate?:number}):boolean{
  if(entry&&typeof entry.rate==="number"&&Number.isFinite(entry.rate)&&entry.rate>=0)return false;
  if(!c)return true;
  const steps=(c.rateHistory||[]).filter(x=>x&&Number.isFinite(Number(x.rate))).slice().sort((a,b)=>String(a.from).localeCompare(String(b.from)));
  if(!steps.length)return !(Number(c.rate)>0);
  const d=isoDay(date);let cur=steps[0];
  for(const st of steps)if(!st.from||(d&&st.from<=d))cur=st;
  return !cur.from&&!(Number(cur.rate)>0);
}
export type RateChangeRow={id:string;date:string;hours:number;from:number;to:number;diff:number};
/** what a rate change from a day would do: the member with the new history, and the entries whose pay would change.
 *  The first change keeps the old rate for everything before the day ("" step), so past hours stay as they were. */
/** baseline — the rate the worker has effectively been paid so far when the project has none (his link's rate), used to
 *  seed the history so earlier days keep it */
export function rateChange(s:Statement,memberId:string,newRate:number,fromDay:string,baseline?:number):{member:CrewMember;rows:RateChangeRow[];diff:number}|null{
  const c=(s.crew||[]).find(x=>x.id===memberId);const day=isoDay(fromDay);
  if(!c||!day||!(Number(newRate)>=0))return null;
  const rate=r2(Number(newRate));
  const seed=Number(c.rate)||Number(baseline)||0;
  const hist=(c.rateHistory&&c.rateHistory.length?c.rateHistory:[{from:"",rate:seed}]).filter(x=>x.from!==day).map(x=>({...x,id:x.id||stepId(x.from)}));
  const nextHist=[...hist,{id:stepId(day),from:day,rate}].sort((a,b)=>String(a.from).localeCompare(String(b.from)));
  const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
  const member:CrewMember={...c,rateHistory:nextHist};member.rate=rateOn(member,today);
  const rows:RateChangeRow[]=[];
  for(const w of s.workLog||[]){
    if(w.workerId!==c.id||!(Number(w.hours)>0))continue;
    // a legacy member ($0 on the project, paid by his link's rate) was effectively paid the baseline — compare against it
    const legacy=!(c.rateHistory||[]).length&&!(Number(c.rate)>0)&&!(typeof w.rate==="number");
    const a=legacy?Number(baseline)||0:rateOn(c,w.date,w),b=rateOn(member,w.date,w);
    if(Math.abs(a-b)>1e-9)rows.push({id:w.id,date:isoDay(w.date),hours:Number(w.hours)||0,from:a,to:b,diff:r2((Number(w.hours)||0)*(b-a))});
  }
  return {member,rows,diff:r2(rows.reduce((x,r)=>x+r.diff,0))};
}

/** the helper portal's rate for a day: entry's own or the rate history when set; otherwise, as before, the project rate
 *  and, when that is 0, the rate on the helper's link */
export function helperDayRate(me:CrewMember|undefined,linkRate:number,date:string,entry?:{rate?:number}):number{
  if(me&&(typeof entry?.rate==="number"||(me.rateHistory||[]).length))return rateOn(me,date,entry);
  return (me&&Number(me.rate))||Number(linkRate)||0;
}
