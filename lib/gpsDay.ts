// Several projects on one day at one address (owner's request, 22.12.2026). GPS cannot tell floors apart: it knows who was at the
// address and for how long. The owner marks the day's projects; with two or more the hours wait and he divides them.
// Pure rules only — no database, used by the server and by the screen.

/** the Chicago calendar day of a moment, YYYY-MM-DD */
export const gpsDay=(t:number=Date.now())=>new Date(t).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
type S={id?:string;gpsDays?:unknown};
/** projects marked for that day, in the given order */
export function dayProjects(list:S[],sids:string[],day:string):string[]{
  const on=new Set(list.filter(s=>s.id&&Array.isArray(s.gpsDays)&&(s.gpsDays as unknown[]).includes(day)).map(s=>String(s.id)));
  return sids.filter(x=>on.has(x));
}
const KEEP_DAYS=60;
/** mark / unmark a project for a day (old marks are dropped) */
export function withDay(days:string[]|undefined,day:string,on:boolean):string[]{
  const min=gpsDay(Date.parse(day+"T12:00:00Z")-KEEP_DAYS*864e5);
  const rest=(days||[]).filter(d=>d!==day&&d>=min);
  return on?[...rest,day].sort():rest;
}

export type Part={sid:string;hours:number};
export type SplitRow={id:string;hours:number};
export type Piece={row:string;sid:string;hours:number;/** the first piece keeps the original record */first:boolean};
const c=(h:number)=>Math.round((Number(h)||0)*100);
/** Divide the waiting records between projects: records in order are poured into the parts in order, in hundredths of an hour,
 *  so nothing is lost or added. null — the parts do not add up to the records exactly. */
export function pour(rows:SplitRow[],parts:Part[]):Piece[]|null{
  const ps=parts.map(p=>({sid:String(p.sid),left:c(p.hours)}));
  if(!rows.length||!ps.length||ps.some(p=>!p.sid||p.left<0)||new Set(ps.map(p=>p.sid)).size!==ps.length)return null;
  if(rows.some(r=>c(r.hours)<0)||rows.reduce((a,r)=>a+c(r.hours),0)!==ps.reduce((a,p)=>a+p.left,0))return null;
  const main=ps.find(p=>p.left>0)||ps[0];const out:Piece[]=[];let i=0;
  for(const r of rows){
    let h=c(r.hours);
    if(!h){out.push({row:r.id,sid:main.sid,hours:0,first:true});continue}   // "check the hours" record: follows the main project
    let first=true;
    while(h>0){
      while(i<ps.length&&ps[i].left===0)i++;
      const take=Math.min(h,ps[i].left);
      out.push({row:r.id,sid:ps[i].sid,hours:take/100,first});first=false;ps[i].left-=take;h-=take;
    }
  }
  return out;
}
/** an even split in quarter hours; the remainder goes to the first project */
export function evenly(total:number,sids:string[]):Record<string,number>{
  const n=sids.length;const out:Record<string,number>={};if(!n)return out;
  const each=Math.floor(c(total)/n/25)*25;
  sids.forEach((s,i)=>{out[s]=(i?each:c(total)-each*(n-1))/100});
  return out;
}
