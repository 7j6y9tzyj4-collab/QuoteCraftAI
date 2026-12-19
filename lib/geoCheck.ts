import {createHash} from "crypto";

// 📍 Перевірки GPS-подій помічника (чисті функції — покриті тестами в tests/unit/round3.test.mjs).

/** id телефона з застосунку → sha256 (у базі зберігаємо лише хеш, не сам id) */
export function deviceHash(raw:unknown):string{
  const d=typeof raw==="string"&&/^[A-Za-z0-9-]{16,64}$/.test(raw)?raw:"";
  return d?createHash("sha256").update(d,"utf8").digest("hex"):"";
}

/** результат атомарної прив'язки телефона: продовжуємо ЛИШЕ якщо база повернула саме наш хеш */
export function bindOutcome(won:unknown,dev:string):"ok"|"mismatch"|"unavailable"{
  if(typeof won!=="string"||!won)return "unavailable";   // NULL: посилання відкликане / не знайдене
  return dev&&won===dev?"ok":"mismatch";
}

export type Fix={lat:number;lng:number;acc:number;fixAt:number|null};
/** координати з події: лише реальні числа в межах; точність гірша за 1.5 км — вважаємо, що координат немає */
export function parseFix(b:{lat?:unknown;lng?:unknown;acc?:unknown;fixAt?:unknown}|null|undefined):Fix|null{
  if(!b)return null;
  if(b.lat==null||b.lng==null||b.lat===""||b.lng==="")return null;
  const lat=Number(b.lat),lng=Number(b.lng),acc=b.acc==null||b.acc===""?NaN:Number(b.acc);
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||!Number.isFinite(acc))return null;   // без точності — недостовірно
  if(lat<-90||lat>90||lng<-180||lng>180||(lat===0&&lng===0))return null;
  if(acc<0||acc>1500)return null;
  const t=typeof b.fixAt==="number"?b.fixAt:Date.parse(String(b.fixAt??""));
  return {lat,lng,acc,fixAt:Number.isFinite(t)?t:null};
}

export function distM(a:{lat:number;lng:number},b:{lat:number;lng:number}):number{
  const R=6371000,r=Math.PI/180,dLat=(b.lat-a.lat)*r,dLng=(b.lng-a.lng)*r;
  const h=Math.sin(dLat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(h)));
}

// Межі (обґрунтування — docs/audit-round4):
//  VERIFY: свіжа (≤ 5 хв від події) і точна (≤ 200 м) позиція в межах радіуса + похибка + 150 м → «підтверджено».
//  REJECT: свіжа й точна позиція далі ніж радіус + похибка + 1000 м → телефон точно не біля об'єкта, зміну не відкриваємо.
//  Усе інше (немає координат, стара/неточна позиція, подія з черги офлайн, проміжна відстань) — приймаємо як «не підтверджено»:
//  iOS повідомляє про вхід у зону із запізненням, а втрачена справжня зміна гірша за позначку «перевір».
export const VERIFY_MARGIN_M=150, REJECT_MARGIN_M=1000, MAX_ACC_M=200, MAX_FIX_AGE_MS=5*60e3;
export type Arrival={ok:boolean;verified:boolean;dist:number|null;reason?:string};
export function arrivalCheck(fix:Fix|null,site:{lat:number;lng:number}|null,radius:number,eventAt:number=Date.now()):Arrival{
  if(!fix||!site)return {ok:true,verified:false,dist:null,reason:!fix?"no fix":"site not geocoded"};
  return arrivalCheckDist({dist:Math.round(distM(fix,site)),acc:fix.acc,fixAt:fix.fixAt},radius,eventAt);
}
/** the same check from a distance the phone already computed (new app — no coordinates leave the phone) */
export type DistFix={dist:number;acc:number;fixAt:number|null};
export function arrivalCheckDist(d:DistFix|null,radius:number,eventAt:number=Date.now()):Arrival{
  if(!d)return {ok:true,verified:false,dist:null,reason:"no fix"};
  const dist=Math.round(d.dist);
  const fresh=d.fixAt!=null&&Math.abs(eventAt-d.fixAt)<=MAX_FIX_AGE_MS;
  const accurate=d.acc<=MAX_ACC_M;
  if(!fresh||!accurate)return {ok:true,verified:false,dist,reason:!fresh?"stale fix":"inaccurate fix"};
  if(dist<=radius+d.acc+VERIFY_MARGIN_M)return {ok:true,verified:true,dist};
  if(dist>radius+d.acc+REJECT_MARGIN_M)return {ok:false,verified:false,dist,reason:`far from site: ${dist} m`};
  return {ok:true,verified:false,dist,reason:"between verify and reject distance"};
}

/** Підтвердження обробки GPS-події: лише явне true від finish_geo_event (рядок справді оновлено). Будь-що інше → 503, телефон повторить. */
export function finishConfirmed(res:{data:unknown;error:unknown}):boolean{
  return !res.error&&res.data===true;
}

/** Рішення для «прийшов» (enter) з урахуванням порядку подій (офлайн-черга може доставити стару подію пізно).
 *  at — час події; open — відкрита зміна (будь-який об'єкт); lastExitAny — найпізніший кінець закритої зміни помічника (будь-який об'єкт);
 *  lastHere — остання закрита зміна на цьому об'єкті. */
export type EnterDecision="ignore_older_than_open"|"already_on_site"|"switch_site"|"ignore_older_than_last_exit"|"rejoin"|"start";
export function enterDecision(p:{at:number;sameSite:boolean;openStart:number|null;lastExitAny:number|null;lastHere:{end:number;geo:boolean}|null;rejoinMs:number}):EnterDecision{
  if(p.openStart!=null){
    if(p.at<=p.openStart)return "ignore_older_than_open";       // стара подія прибуття не закриває новішу зміну
    return p.sameSite?"already_on_site":"switch_site";
  }
  if(p.lastExitAny!=null&&p.at<p.lastExitAny)return "ignore_older_than_last_exit"; // прибуття до вже записаного виходу — минуле
  if(p.lastHere&&p.lastHere.geo&&p.at>=p.lastHere.end&&p.at-p.lastHere.end<p.rejoinMs)return "rejoin";
  return "start";
}
/** Рішення для «вийшов» (exit) відкритої зміни на цьому об'єкті. */
export type ExitDecision="ignore_older_than_open"|"settling"|"stale"|"close";
export function exitDecision(p:{at:number;openStart:number;live:boolean;maxShiftMs:number}):ExitDecision{
  if(p.at<=p.openStart)return "ignore_older_than_open";
  if(!p.live&&p.at-p.openStart<2*60e3)return "settling";
  if(p.at-p.openStart>p.maxShiftMs)return "stale";
  return "close";
}
/** A phone leaving one site fires "exit" for every site region at once. If any shift of this worker
 *  was closed within SIBLING_EXIT_MS of this exit, the exit is a sibling of that real departure —
 *  not a separate departure from another site. Only orphan exits (no open shift) are checked. */
export const SIBLING_EXIT_MS=60e3;
export function isSiblingExit(at:number,closedEnds:number[]):boolean{
  return closedEnds.some(e=>Number.isFinite(e)&&Math.abs(at-e)<=SIBLING_EXIT_MS);
}

// ---- GPS-0: event time, late delivery, exit sanity ----
/** An event may wait in the phone queue (no signal, iOS suspended the app). Late ones are labelled, not alarmed about. */
export const LATE_MIN=10;
export const MAX_EVENT_AGE_MS=24*3600e3;
export type EventTime={at:number;lateMin:number;tooOld:boolean;reason?:string};
/** The phone's event time. Never silently replaced: a missing/future time uses "now" (marked), an older-than-a-day event is flagged as too old. */
export function eventTime(raw:unknown,now:number):EventTime{
  const t=new Date(String(raw??"")).getTime();
  if(!Number.isFinite(t))return {at:now,lateMin:0,tooOld:false,reason:"no phone time"};
  if(t>now+60e3)return {at:now,lateMin:0,tooOld:false,reason:"phone time in the future"};
  const lateMin=Math.max(0,Math.round((now-t)/60e3));
  if(now-t>MAX_EVENT_AGE_MS)return {at:t,lateMin,tooOld:true,reason:"older than a day"};
  return {at:t,lateMin,tooOld:false};
}
export const isLate=(e:{lateMin:number})=>e.lateMin>LATE_MIN;

/** "Exit" while the phone's own fresh, accurate position is clearly inside the site zone — GPS drift, not a departure.
 *  Strict on purpose (dist + accuracy within the zone radius) so a real departure is never kept open by this. */
export const EXIT_FIX_MAX_ACC_M=65, EXIT_FIX_MAX_AGE_MS=2*60e3, EXIT_FIX_CLOCK_SLACK_MS=10_000;
export type ExitPlace={inside:boolean;dist:number|null;reason:string};
export function exitInsideSite(fix:Fix|null,site:{lat:number;lng:number}|null,radius:number,eventAt:number):ExitPlace{
  if(!fix)return {inside:false,dist:null,reason:"no fix"};
  if(!site)return {inside:false,dist:null,reason:"site not geocoded"};
  return exitInsideDist({dist:Math.round(distM(fix,site)),acc:fix.acc,fixAt:fix.fixAt},radius,eventAt);
}
/** the same check from a distance the phone already computed */
export function exitInsideDist(d:DistFix|null,radius:number,eventAt:number):ExitPlace{
  if(!d)return {inside:false,dist:null,reason:"no fix"};
  const dist=Math.round(d.dist);
  // only a position measured AFTER the exit fired counts: a cached on-site fix from before a real departure must never keep the shift open.
  // The current app stamps `at` only after its location lookup (up to 8 s), so a fix up to 10 s before `at` is still post-exit.
  if(d.fixAt==null||d.fixAt<eventAt-EXIT_FIX_CLOCK_SLACK_MS||d.fixAt-eventAt>EXIT_FIX_MAX_AGE_MS)return {inside:false,dist,reason:"fix not taken after the exit"};
  if(d.acc>EXIT_FIX_MAX_ACC_M)return {inside:false,dist,reason:"inaccurate fix"};
  if(dist+d.acc<=radius)return {inside:true,dist,reason:"phone inside the site zone"};
  return {inside:false,dist,reason:"outside or unclear"};
}
