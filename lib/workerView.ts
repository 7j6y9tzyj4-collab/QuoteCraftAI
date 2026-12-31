import {supabaseAdmin} from "./supabaseAdmin";
import {helperDayRate,currentRate,type Statement} from "./statement";
import type {SavedCalc} from "./calcTypes";
import {normDate} from "./receiptBatch";
import {usableLink,type LinkPurpose} from "./linkGuard";
import {ownerSites,ownerZoneProjects} from "./ownerSites";
import {sumRange,monthRange} from "./workerMonth";

// Дані для сторінки помічника /w/<token>: тільки його проєкти, без цін клієнта і мого заробітку.
export type WorkerLink={token:string;user_id:string;worker:string;rate:number;projects:string[];revoked:boolean;expo_token?:string|null;/** GPS-7a: the owner's service GPS link (server-set) */self?:boolean;gps_domain?:string|null;/** from when the owner's GPS writes real hours (server-set) */self_live_since?:string|null};
export type WorkerDay={date:string;hours:number;/** the rate for that day (rate history) */rate?:number;/** a fixed addition of that day (truck, gas, bonus), no hours */extra?:number;note:string;pending:boolean};
export type WorkerProject={sid:string;client:string;project:string;address:string;phone:string;access?:string;
  scope:{name:string;qty:number;unit:string;note:string;optional:boolean}[];notes:string;
  myReceipts:{id:string;date:string;store:string;amount:number;pending:boolean;mine:boolean;card:string;items:string;photo:boolean;payer:"mine"|"biz"|"none"}[];reimb:number;
  materials:{name:string;qty:number;unit:string;note:string}[];
  days:WorkerDay[];hours:number;receipts:number;photos:number;
  /** гроші по цьому об'єкту: ставка, заробив, чеки з його картки, виплачено, винні */
  rate:number;earned:number;paid:number;owed:number;payouts:{date:string;amount:number;method:string}[]};
export type WorkerView={company:string;worker:string;rate:number;projects:WorkerProject[];hours:number;earned:number;paid:number;reimb:number;/** receipts from his card that are still unpaid (a project paid in full has none) */reimbOwed:number;owed:number;
  /** головна помічника: цей тиждень, де сьогодні, найближчі роботи, остання виплата */
  week:{hours:number;earned:number;/** the one rate of the week's hours, null when rates differ */rate?:number|null};today:{sid:string;client:string;title:string;address:string;phone:string;access?:string;time?:string}[];
  soon:{client:string;title:string;start:string;time?:string}[];lastPaid:{date:string;amount:number;method?:string}|null;
  /** цей календарний місяць по сьогодні: години, заробив, скільки днів працював */month:{ym:string;hours:number;earned:number;days:number};
  /** понеділок цього тижня (YYYY-MM-DD) — для перегляду по тижнях */weekFrom:string;
  /** відкрита зміна (натиснув «Почав роботу») */shift?:{id:string;sid:string;start:string;dist:number|null}|null;
  /** перерви між змінами за GPS (виїжджав з об'єкта), на які ще не відповів «рахувати чи ні» */gaps?:{id:string;sid:string;client:string;from:string;to:string;min:number}[]};

const n=(s:string)=>String(s||"").trim().toLowerCase();

/** A helper link by default. The owner's self link is returned ONLY for purpose "gps" (the GPS event route) — every other
 *  caller (portal, hours, receipts, photos, push) gets null for it, decided on the server from the database row. */
export async function loadLink(token:string,purpose:LinkPurpose="helper"):Promise<WorkerLink|null>{
  if(!/^[0-9a-f-]{36}$/i.test(token))return null;
  const {data}=await supabaseAdmin.from("worker_links").select("*").eq("token",token).maybeSingle();
  return usableLink(data as WorkerLink|null,purpose);
}

/** GPS-7a: the owner's own sites as a minimal view for the GPS route (zones + project check): the projects "In progress"
 *  and today's scheduled ones (the owner reminders' choice, all projects at an address). No prices, no money.
 *  A database read error throws → the GPS route answers 5xx → the phone keeps and retries the event (never 400). */
export async function ownerView(link:WorkerLink):Promise<Pick<WorkerView,"projects"|"today">>{
  const z=ownerZoneProjects(await ownerSites(link.user_id));
  return {projects:z.projects as unknown as WorkerProject[],today:z.today};
}

/** the helper's rate on a project: an explicit dated rate (even $0) wins; legacy members without history keep the old
 *  fallback (project rate, else the link's) */
export function projectRate(me:{rate?:number;rateHistory?:unknown[]}|undefined,linkRate:number):number{
  if(!me)return Number(linkRate)||0;
  return (me.rateHistory||[]).length?currentRate(me as any):currentRate(me as any)||Number(linkRate)||0;
}
/** the week's hours and pay, each day at its own rate, plus the distinct rates (to show "× $rate" only when there is one) */
export function weekOf(days:{date:string;hours:number;rate?:number}[],from:string,to:string,fallback:number){
  let hours=0,earned=0;const rates=new Set<number>();
  for(const d of days)if(d.date>=from&&d.date<=to){const r=d.rate??fallback;hours+=d.hours;earned+=d.hours*r;if(d.hours>0)rates.add(r)}
  return {hours,earned,rates};
}
export async function workerView(link:WorkerLink):Promise<WorkerView>{
  const uid=link.user_id;
  const [{data:st},{data:calcs},{data:clients},{data:inbox}]=await Promise.all([
    supabaseAdmin.from("user_statements").select("statements").eq("user_id",uid).maybeSingle(),
    supabaseAdmin.from("user_calc_estimates").select("id,data").eq("user_id",uid),
    supabaseAdmin.from("user_clients").select("data").eq("user_id",uid),
    supabaseAdmin.from("worker_inbox").select("sid,kind,payload,created_at").eq("token",link.token).is("applied_at",null),
  ]);
  const {data:sh}=await supabaseAdmin.from("worker_shifts").select("id,sid,start_at,start_dist_m").eq("token",link.token).is("end_at",null).order("start_at",{ascending:false}).limit(1);
  const shiftRow=(sh||[])[0] as any;
  const tISO=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
  const shift=(iso:string,k:number)=>{const d=new Date(iso+"T12:00:00");d.setDate(d.getDate()+k);return d.toLocaleDateString("sv-SE")};
  const wd=new Date(tISO+"T12:00:00").getDay();const weekFrom=shift(tISO,-((wd+6)%7)); // з понеділка
  let wkH=0,wkE=0;const wkRates=new Set<number>();let lastPaid:{date:string;amount:number;method?:string}|null=null;
  const list=((st?.statements||[]) as Statement[]);
  const saved=((calcs||[]) as {id:string;data:SavedCalc}[]).map(r=>({...r.data,id:r.id}));
  const cl=((clients||[]) as {data:any}[]).map(r=>r.data||{});
  let hours=0,earned=0,paid=0,reimbAll=0,reimbOwed=0;
  const projects:WorkerProject[]=[];
  for(const sid of link.projects){
    const s=list.find(x=>x.id===sid);if(!s)continue;
    const calc=saved.find(c=>c.id===s.calcId)||(s.quoteToken?saved.find(c=>c.shareToken===s.quoteToken):undefined)||saved.find(c=>n(c.client)===n(s.client)&&n(c.project)===n(s.project));
    const client=cl.find(c=>n(c.name)===n(s.client));
    const me=(s.crew||[]).find(c=>!c.self&&n(c.name)===n(link.worker));
    const days:WorkerDay[]=[];
    let ex=0;      // фіксовані доплати (трак, бензин, премія) — не години
    // a day's rate: the entry's own, else the rate history; with neither, the old fallback (project rate, else the link's)
    const dayRate=(date:string,w?:{rate?:number})=>helperDayRate(me,link.rate,date,w);
    if(me)for(const w of s.workLog||[])if(w.workerId===me.id){const am=Number(w.amount)||0;ex+=am;days.push({date:normDate(w.date),hours:Number(w.hours)||0,rate:dayRate(w.date,w),extra:am||undefined,note:[w.note||"",am?`+$${am}`:""].filter(Boolean).join(" · "),pending:false})}
    for(const i of (inbox||[]) as any[])if(i.sid===sid&&i.kind==="hours"){const dt=normDate(i.payload?.date)||String(i.created_at).slice(0,10);days.push({date:dt,hours:Number(i.payload?.hours)||0,rate:dayRate(dt),note:String(i.payload?.note||""),pending:true})}
    days.sort((a,b)=>b.date.localeCompare(a.date));
    const h=days.reduce((a,d)=>a+d.hours,0);
    // an explicit dated rate (even $0) is never replaced by the link's rate; legacy members without history keep the old fallback
    const rate=projectRate(me,link.rate);
    const p=me?(s.payouts||[]).filter(x=>x.workerId===me.id).reduce((a,x)=>a+(Number(x.amount)||0),0):0;
    // чеки, оплачені його карткою (прийняті власником) — їх треба повернути
    const rb=s.receipts.filter(r=>n(r.paidBy||"")===n(link.worker)).reduce((a,r)=>a+(Number(r.amount)||0),0);
    // each day at the rate in force that day (rate history)
    const pay=days.reduce((a,d)=>a+d.hours*(d.rate??rate),0);
    hours+=h;earned+=pay+ex;paid+=p;reimbAll+=rb;
    // for the "work + receipts" caption only: payouts cover the work first, so receipts count as owed only while the project is not paid in full
    reimbOwed+=Math.min(rb,Math.max(0,pay+ex+rb-p));
    if(me)for(const w of s.workLog||[])if(w.workerId===me.id&&Number(w.amount)){const dt=normDate(w.date);if(dt>=weekFrom&&dt<=tISO)wkE+=Number(w.amount)||0}
    {const w=weekOf(days,weekFrom,tISO,rate);wkH+=w.hours;wkE+=w.earned;w.rates.forEach(r=>wkRates.add(r))}
    if(me)for(const x of s.payouts||[])if(x.workerId===me.id){const dt=normDate(x.date);if(!lastPaid||dt>lastPaid.date)lastPaid={date:dt,amount:Number(x.amount)||0,method:x.method}}
    const items=(calc?.items||[]).filter(i=>!/^OPTION/i.test(i.name));
    const myPay=me?(s.payouts||[]).filter(x=>x.workerId===me.id).map(x=>({date:normDate(x.date),amount:Number(x.amount)||0,method:String(x.method||"")})).sort((a,b)=>b.date.localeCompare(a.date)):[];
    const r2p=(x:number)=>Math.round(x*100)/100;
    projects.push({rate,earned:r2p(pay+ex),paid:r2p(p),owed:r2p(pay+ex+rb-p),payouts:myPay,reimb:Math.round(rb*100)/100,sid,client:s.client,project:s.project,address:String(client?.address||""),phone:String(client?.phone||""),access:String(s.access||"").slice(0,300)||undefined,
      // немає естімейту з калькулятора — показуємо рядки «Робота» з проєкту (без сум) і погоджені доплати
      scope:items.length?items.map(i=>({name:i.name,qty:Number(i.quantity)||0,unit:i.unit,note:String(i.note||""),optional:!!i.optional}))
        :[...s.labor.filter(l=>String(l.description||"").trim()&&!/^Agreed work \(per estimate\)$/i.test(String(l.description).trim())).map(l=>({name:String(l.description).replace(/^Change order #\d+:\s*/i,""),qty:1,unit:"each",note:"",optional:false})),
          ...(s.changes||[]).filter(c=>c.status==="accepted").flatMap(c=>c.lines.filter(x=>String(x.description||"").trim()).map(x=>({name:String(x.description),qty:1,unit:"each",note:"",optional:false})))]
          .filter((x,i,a)=>a.findIndex(y=>y.name===x.name)===i),
      notes:"", // умови для клієнта (оплата, що не входить) помічнику не показуємо
      materials:items.filter(i=>(Number(i.materialRate)||0)>0&&!i.optional).map(i=>({name:i.name,qty:Number(i.quantity)||0,unit:i.unit,note:String(i.note||"")})),
      days,hours:Math.round(h*100)/100,
      // чеки, які додав саме цей помічник (уже прийняті + ще не переглянуті власником)
      myReceipts:[...s.receipts.filter(r=>n(r.by||"")===n(link.worker)).map(r=>({id:r.id,date:normDate(r.date),store:String(r.store||""),amount:Number(r.amount)||0,pending:false,mine:n(r.paidBy||"")===n(link.worker),card:String(r.card||""),items:String(r.items||"").slice(0,300),photo:!!r.photoPath,payer:(n(r.paidBy||"")===n(link.worker)?"mine":r.paidBy==="biz"?"biz":"none") as "mine"|"biz"|"none"})),
        ...((inbox||[]) as any[]).filter(i=>i.sid===sid&&i.kind==="receipt").map(i=>({id:String(i.payload?.id||""),date:normDate(i.payload?.date)||String(i.created_at).slice(0,10),store:String(i.payload?.store||""),amount:Number(i.payload?.amount)||0,pending:true,mine:n(i.payload?.paidBy||"")===n(link.worker),card:String(i.payload?.card||""),items:String(i.payload?.items||"").slice(0,300),photo:!!i.payload?.photoPath,payer:(n(i.payload?.paidBy||"")===n(link.worker)?"mine":i.payload?.paidBy==="biz"?"biz":"none") as "mine"|"biz"|"none"}))]
        .sort((a,b)=>b.date.localeCompare(a.date)),
      receipts:s.receipts.length+((inbox||[]) as any[]).filter(i=>i.sid===sid&&i.kind==="receipt").length,
      photos:(s.photos||[]).length+((inbox||[]) as any[]).filter(i=>i.sid===sid&&i.kind==="photo").length});
  }
  const r2=(x:number)=>Math.round(x*100)/100;
  const {data:set}=await supabaseAdmin.from("user_settings").select("company,schedule").eq("user_id",uid).maybeSingle();
  // графік: роботи, де призначений цей помічник
  type J={client?:string;title?:string;start?:string;days?:number;sat?:boolean;sid?:string;worker?:string;time?:string};
  const jobs=(Array.isArray((set as any)?.schedule)?(set as any).schedule:[] as J[]).filter((j:J)=>j.start&&n(j.worker||"")===n(link.worker)) as J[];
  const endOf=(j:J)=>{const d=new Date(String(j.start)+"T12:00:00");let left=Math.max(1,Math.ceil(Number(j.days)||1));for(let g=0;g<400;g++){const w=d.getDay();if(w!==0&&(w!==6||j.sat)){left--;if(left<=0)break}d.setDate(d.getDate()+1)}return d.toLocaleDateString("sv-SE")};
  const projOf=(j:J)=>projects.find(p=>j.sid?p.sid===j.sid:n(p.client)===n(j.client||""));
  const today:WorkerView["today"]=[];
  for(const j of jobs)if(String(j.start)<=tISO&&endOf(j)>=tISO){const p=projOf(j);today.push({sid:p?.sid||"",client:String(j.client||p?.client||""),title:String(j.title||p?.project||""),address:p?.address||"",phone:p?.phone||"",access:p?.access,time:j.time||undefined})}
  // нема в графіку — показуємо об'єкти, де він записував години за останні 3 дні
  const from3=shift(tISO,-3);
  for(const p of projects)if(!today.some(x=>x.sid===p.sid)&&p.days.some(d=>d.date>=from3&&d.date<=tISO))today.push({sid:p.sid,client:p.client,title:p.project,address:p.address,phone:p.phone,access:p.access});
  const soon=jobs.filter(j=>String(j.start)>tISO&&String(j.start)<=shift(tISO,14)).sort((a,b)=>String(a.start).localeCompare(String(b.start))).slice(0,4).map(j=>({client:String(j.client||""),title:String(j.title||""),start:String(j.start),time:j.time||undefined}));
  let gaps:WorkerView["gaps"]=[];
  try{const {data:gr}=await supabaseAdmin.from("worker_gaps").select("id,sid,from_at,to_at").eq("token",link.token).is("answer",null).gte("from_at",new Date(Date.now()-3*86400e3).toISOString()).order("from_at");
    gaps=((gr||[]) as any[]).filter(g=>link.projects.includes(g.sid)).map(g=>({id:g.id,sid:g.sid,client:projects.find(p=>p.sid===g.sid)?.client||"",from:g.from_at,to:g.to_at,min:Math.round((new Date(g.to_at).getTime()-new Date(g.from_at).getTime())/60e3)}))}catch{}
  return {gaps,shift:shiftRow?{id:shiftRow.id,sid:shiftRow.sid,start:shiftRow.start_at,dist:shiftRow.start_dist_m??null}:null,weekFrom,month:{ym:tISO.slice(0,7),...sumRange(projects,monthRange(tISO.slice(0,7)).from,tISO)},week:{hours:r2(wkH),earned:r2(wkE),rate:wkRates.size===1?[...wkRates][0]:wkRates.size?null:undefined},today,soon,lastPaid,company:String((set as any)?.company?.name||""),worker:link.worker,rate:link.rate,projects,hours:r2(hours),earned:r2(earned),paid:r2(paid),reimb:r2(reimbAll),reimbOwed:r2(reimbOwed),owed:r2(earned+reimbAll-paid)};
}
