// Finished work: the owner ticks the lines that are done, and he (and the client, once he turns it on) sees how much of the
// job is finished, stage by stage. Display only: totals, balance, "due now" and payments never read anything from here.
import type {Statement} from "./statement";

export type StageKey="demo"|"rough"|"prep"|"tile"|"finish";
export const STAGES:{key:StageKey;en:string;uk:string}[]=[
  {key:"demo",en:"Demolition",uk:"Демонтаж"},
  {key:"rough",en:"Plumbing, electrical and framing",uk:"Сантехніка, електрика, каркас"},
  {key:"prep",en:"Preparation for tile and paint",uk:"Підготовка під плитку і фарбу"},
  {key:"tile",en:"Tile",uk:"Плитка"},
  {key:"finish",en:"Installation and finish",uk:"Встановлення і фініш"},
];
/** the stage a work line belongs to, read from its (English or Ukrainian) description; unknown work goes to the last stage */
export function stageOf(description:string):StageKey{
  // "Powder → Pantry: Remove existing toilet" — the part before the colon is the room, not the work
  const d=String(description||"").toLowerCase().replace(/^[^:]{0,40}→[^:]{0,40}:\s*/,"").trim();
  if(/^(remove|demolish|demolition|demo\b|tear out|haul away|dispose|демонтаж|зняти|знести|вивіз|вивезти)/.test(d))return "demo";
  if(/^(install (sliding )?.*glass door|paint\b|install (new )?(toilet|vanity|mirror)|(re)?place .*(switch|outlet|light))/.test(d))return "finish";
  if(/mosaic|grout|mitered|metal edge trim|^(additional )?wall tile|^tile\b|sloped tile|мозаїк|затирк/.test(d))return "tile";
  if(/rough.?in|framing|\bframe\b|blocking|relocate|rework|reframe|water (and drain )?lines?\b|drain lines?\b|\bducts?\b|\bvents?\b|ventilation|wiring|electrical|outlet|^cap\b|plumbing|pocket door|washer hookup|heat supply|door opening|lighting zones|steam generator|tray ceiling|extend existing|open basement|(install|встановити).*bathtub|сантехнік|електри|каркас|розводк/.test(d))return "rough";
  if(/cement board|waterproof|^prime|level(l)?ing|drywall|shower pan|shower curb|kerdi|repair walls|^patch|heated floor|гідроізоляц|гіпсокартон|вирівн|стяжк|ґрунт/.test(d))return "prep";
  if(/\btiled?\b|niche|плитк|ніш/.test(d))return "tile";
  return "finish";
}

const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
/** one line of work as this screen sees it: a labor line, or a line of a change order */
export type DoneItem={id:string;/** the change order the line belongs to */co?:string;coNo?:number;/** the client has agreed to it */agreed:boolean;draft?:boolean;description:string;amount:number;done?:string;stage:StageKey};
/** every line that can be ticked. An agreed change order is listed by its own lines, not by the single labor line made from it */
export function doneItems(s:Statement):DoneItem[]{
  const cos=s.changes||[];
  const fromCo=new Set(cos.filter(c=>c.status==="accepted"&&c.laborLineId).map(c=>c.laborLineId));
  const ok=(l:{description:string;amount:number})=>Number(l.amount)>0;   // credits, discounts and unpriced lines are not finished work
  return [
    ...s.labor.filter(l=>ok(l)&&!fromCo.has(l.id)).map(l=>({id:l.id,agreed:true,description:l.description,amount:r2(l.amount),done:l.done,stage:stageOf(l.description)})),
    ...cos.flatMap(c=>c.lines.filter(ok).map(l=>({id:l.id,co:c.id,coNo:c.no,agreed:c.status==="accepted",draft:c.status==="draft",description:l.description,amount:r2(l.amount),done:l.done,stage:stageOf(l.description)}))),
  ];
}
export type DoneSummary={done:number;all:number;pct:number;/** done, but the client has not agreed to the price yet */waiting:number;
  stages:{key:StageKey;en:string;uk:string;done:number;all:number;lines:DoneItem[]}[]};
/** `done` / `all` count only work the client has agreed to; finished work of an open change order is told apart in `waiting` */
export function doneSummary(items:DoneItem[]):DoneSummary{
  const sum=(a:DoneItem[])=>r2(a.reduce((x,i)=>x+i.amount,0));
  const ag=items.filter(i=>i.agreed);const done=sum(ag.filter(i=>i.done)),all=sum(ag);
  return {done,all,pct:all>0?(done>=all?100:Math.min(99,Math.floor(done/all*100))):0,waiting:sum(items.filter(i=>!i.agreed&&i.done)),
    stages:STAGES.map(s=>{const l=ag.filter(i=>i.stage===s.key);return {...s,done:sum(l.filter(i=>i.done)),all:sum(l),lines:l}}).filter(s=>s.lines.length>0)};
}
/** tick or untick lines; `on` is the day (ISO) or undefined to untick */
export function markDone(s:Statement,ids:string[],on:string|undefined):Pick<Statement,"labor"|"changes">{
  const set=new Set(ids);
  const put=<T extends {id:string;done?:string}>(l:T):T=>{if(!set.has(l.id))return l;const n={...l};if(on)n.done=n.done||on;else delete n.done;return n};
  return {labor:s.labor.map(put),changes:s.changes?.map(c=>({...c,lines:c.lines.map(put)}))};
}
/** a new version of the estimate replaces the labor lines: the ticks stay on the lines with the same text */
export function keepDone<T extends {description:string;done?:string}>(next:T[],prev:{description:string;done?:string}[]):T[]{
  const k=(x:string)=>x.trim().toLowerCase();const m=new Map(prev.filter(l=>l.done).map(l=>[k(l.description),l.done]));
  return next.map(l=>m.has(k(l.description))&&!l.done?{...l,done:m.get(k(l.description))}:l);
}
export type ClientDone={done:number;all:number;pct:number;/** store receipts so far; absent when materials are a fixed price or included */materials?:number;
  stages:{name:string;done:number;lines:{description:string;amount:number}[]}[];
  /** finished work of change orders that were sent but not approved */waiting:{no:number;description:string;amount:number}[];waitingTotal:number};
/** what the client may see: nothing until the owner turns it on, never a line of a draft change order, never the margin of a fixed materials price */
export function clientDone(s:Statement,receipts:number):ClientDone|undefined{
  if(!s.doneShown||s.own)return undefined;
  const items=doneItems(s).filter(i=>!i.draft);const m=doneSummary(items);
  const waiting=items.filter(i=>!i.agreed&&i.done).map(i=>({no:i.coNo||0,description:i.description,amount:i.amount}));
  if(m.done<=0&&!waiting.length)return undefined;
  return {done:m.done,all:m.all,pct:m.pct,materials:(!s.matMode||s.matMode==="receipts")&&receipts>0?r2(receipts):undefined,
    stages:m.stages.filter(x=>x.done>0).map(x=>({name:x.en,done:x.done,lines:x.lines.filter(l=>l.done).map(l=>({description:l.description,amount:l.amount}))})),
    waiting,waitingTotal:m.waiting};
}
