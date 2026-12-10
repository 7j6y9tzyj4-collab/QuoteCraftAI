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
  const dist=Math.round(distM(fix,site));
  const fresh=fix.fixAt!=null&&Math.abs(eventAt-fix.fixAt)<=MAX_FIX_AGE_MS;
  const accurate=fix.acc<=MAX_ACC_M;
  if(!fresh||!accurate)return {ok:true,verified:false,dist,reason:!fresh?"stale fix":"inaccurate fix"};
  if(dist<=radius+fix.acc+VERIFY_MARGIN_M)return {ok:true,verified:true,dist};
  if(dist>radius+fix.acc+REJECT_MARGIN_M)return {ok:false,verified:false,dist,reason:`far from site: ${dist} m`};
  return {ok:true,verified:false,dist,reason:"between verify and reject distance"};
}
