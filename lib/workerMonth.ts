// Підсумок годин помічника за період: тиждень або календарний місяць. Чисті функції — працюють і на сервері, і в кабінеті.
// Each day is counted at its own rate; `extra` is a fixed addition (truck, gas, bonus) that has no hours.
export type SumDay={date:string;hours:number;rate?:number;extra?:number};
export type SumProject<D extends SumDay=SumDay>={sid:string;rate:number;days:D[]};

const iso=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const noon=(s:string)=>new Date(s+"T12:00:00");
export const addDays=(s:string,k:number)=>{const d=noon(s);d.setDate(d.getDate()+k);return iso(d)};
/** the Monday of the date's week */
export const mondayOf=(s:string)=>addDays(s,-((noon(s).getDay()+6)%7));
/** "YYYY-MM" moved by k months */
export const addMonths=(ym:string,k:number)=>{const [y,m]=ym.split("-").map(Number);return iso(new Date(y,m-1+k,1,12)).slice(0,7)};
export const monthRange=(ym:string)=>{const from=ym+"-01";return {from,to:addDays(addMonths(ym,1)+"-01",-1)}};
export const dayPay=(d:SumDay,fallback:number)=>d.hours*(d.rate??fallback)+(d.extra||0);
const r2=(x:number)=>Math.round(x*100)/100;

/** hours, pay and days worked between two dates, both included */
export function sumRange(projects:SumProject[],from:string,to:string){
  let hours=0,earned=0;const worked=new Set<string>();
  for(const p of projects)for(const d of p.days)if(d.date>=from&&d.date<=to){hours+=d.hours;earned+=dayPay(d,p.rate);if(d.hours>0)worked.add(d.date)}
  return {hours:r2(hours),earned:r2(earned),days:worked.size};
}
/** a calendar month: the total, its weeks (cut at the month's edges, so they add up to the total) and its jobs */
export function monthSummary(projects:SumProject[],ym:string){
  const {from,to}=monthRange(ym);
  const weeks:{monday:string;from:string;to:string;hours:number;earned:number;days:number}[]=[];
  for(let m=mondayOf(from);m<=to;m=addDays(m,7)){
    const a=m<from?from:m,e=addDays(m,6),b=e>to?to:e;const s=sumRange(projects,a,b);
    if(s.hours||s.earned)weeks.push({monday:m,from:a,to:b,...s});
  }
  const jobs=projects.map(p=>({sid:p.sid,...sumRange([p],from,to)})).filter(j=>j.hours||j.earned).sort((a,b)=>b.earned-a.earned);
  return {from,to,...sumRange(projects,from,to),weeks,jobs};
}
