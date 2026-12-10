import {createHash} from "crypto";

// 📍 Перевірки GPS-подій помічника (чисті функції — покриті тестами в tests/unit/round3.test.mjs).

/** id телефона з застосунку → sha256 (у базі зберігаємо лише хеш, не сам id) */
export function deviceHash(raw:unknown):string{
  const d=typeof raw==="string"&&/^[A-Za-z0-9-]{16,64}$/.test(raw)?raw:"";
  return d?createHash("sha256").update(d,"utf8").digest("hex"):"";
}

export type Fix={lat:number;lng:number;acc:number};
/** координати з події: лише реальні числа в межах; точність гірша за 1.5 км — вважаємо, що координат немає */
export function parseFix(b:{lat?:unknown;lng?:unknown;acc?:unknown}|null|undefined):Fix|null{
  if(!b)return null;
  const lat=Number(b.lat),lng=Number(b.lng),acc=b.acc==null||b.acc===""?50:Number(b.acc);
  if(b.lat==null||b.lng==null||b.lat===""||b.lng==="")return null;
  if(!Number.isFinite(lat)||!Number.isFinite(lng)||!Number.isFinite(acc))return null;
  if(lat<-90||lat>90||lng<-180||lng>180||(lat===0&&lng===0))return null;
  if(acc<0||acc>1500)return null;
  return {lat,lng,acc};
}

export function distM(a:{lat:number;lng:number},b:{lat:number;lng:number}):number{
  const R=6371000,r=Math.PI/180,dLat=(b.lat-a.lat)*r,dLng=(b.lng-a.lng)*r;
  const h=Math.sin(dLat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(h)));
}

/** «прийшов»: телефон справді біля об'єкта? Запас на похибку GPS (до 500 м) + 400 м на запізнілу подію. */
export function arrivalCheck(fix:Fix|null,site:{lat:number;lng:number}|null,radius:number):{ok:boolean;dist:number|null;reason?:string}{
  if(!fix||!site)return {ok:true,dist:null};          // старий застосунок / немає геокоду адреси — не блокуємо
  const dist=Math.round(distM(fix,site));
  const limit=radius+Math.min(fix.acc,500)+400;
  return dist<=limit?{ok:true,dist}:{ok:false,dist,reason:`far from site: ${dist} m > ${Math.round(limit)} m`};
}
