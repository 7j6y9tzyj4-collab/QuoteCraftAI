// Personal Price Intelligence: what the owner's own saved estimates say about each labor rate.
// One engine for the "usual price" hint, the rate history sheet and the "update my price list?" suggestions
// (and later for plan-vs-fact and the assistant). Pure functions: nothing here saves, calls AI or changes a price.
//
// A rate here is always LABOR per unit. `base` is the rate typed in the line (before difficulty and region),
// so it compares directly with the price list; `charged` is what the client's line really carried per unit.
import type {SavedCalc} from "./calcTypes";
import type {PriceRule} from "./types";
import {statementStatus,type Statement} from "./statement";
import {computeCalcLine,computeCalcTotals} from "./calcEngine";
import {findCalcFor} from "./priceHistory";
import {tierItems,inTier} from "./tiers";
import {isMatFeeItem} from "./matFee";

export type RateStage="draft"|"sent"|"project"|"done";
export type RateObs={
  key:string;taskId:string;unit:string;name:string;
  estimateId:string;date:string;client:string;project:string;
  /** labor rate per unit before difficulty and region, qty-weighted inside one estimate. Lines where a minimum
   *  price decided the total are left out of it whenever the job also has a line priced by its rate; when every
   *  line was decided by a minimum price the plain average is kept and `minTopUp` is set. */
  base:number;
  /** labor the line carried per unit: difficulty, region and minimum-price top-up included, discount not */
  charged:number;
  /** the owner typed a rate by hand in at least one line of this job */
  own:boolean;
  /** the hand-typed rate itself (lines typed by hand only, qty-weighted; lines decided by a minimum price left out);
   *  null when no line of this job was typed by hand. Suggestions rest on this, never on a mix with automatic lines. */
  ownBase:number|null;
  /** every line of this job was decided by a minimum price, so there is no rate to learn from here */
  minTopUp:boolean;
  /** some lines (not all) were decided by a minimum price; they are left out of `base` */
  minPartial:boolean;
  /** estimate-level discount on labor, 0..1 */
  discount:number;
  stage:RateStage;
};
const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
const norm=(x:unknown)=>String(x||"").trim().toLowerCase();
export const rateKey=(taskId:string,unit:unknown)=>taskId+"|"+String(unit||"");

/** Finished by the app's own rule (lib/statement.ts). Older or partial records may lack some lists: they are read as empty,
 *  and a record that still cannot be totalled counts as finished only when it says so itself. */
function isDone(st:Statement):boolean{
  try{return statementStatus({...st,labor:st.labor||[],receipts:st.receipts||[],payments:st.payments||[]} as Statement)==="done"}
  catch{return st.status==="done"}
}
/** The lines that really stand for the job's price in an estimate with Good / Better / Best.
 *  • a variant is chosen → that variant's lines, through the app's own `tierItems` (lib/tiers.ts);
 *  • no variant chosen yet → only the lines present in all three: lines that belong to some variants are mutually
 *    exclusive alternatives, and an alternative nobody picked is not a pricing habit;
 *  • no variants → all lines. */
export function evidenceItems(s:SavedCalc){
  const items=s.items||[];const t=s.tiers;
  if(!t||!t.enabled)return items;
  const c=t.chosen;
  if(typeof c==="number"&&c>=0&&c<=2)return tierItems(items,t,c);
  return items.filter(li=>inTier(li,0)&&inTier(li,1)&&inTier(li,2));
}
const RANK:Record<RateStage,number>={draft:0,sent:1,project:2,done:3};
/** «Kitchen (copy) (copy)» is the same job as «Kitchen»: the app's own "duplicate" adds that suffix. */
const baseProject=(x:unknown)=>norm(x).replace(/(\s*\((copy|копія)\))+$/g,"").trim();

/** One observation per job per INDEPENDENT estimate.
 *  The same estimate saved again is the same estimate (same id). A copy is recognised precisely where the data allows:
 *   • `copyOf` — the id of the estimate a chain of copies started from, written by the app's "duplicate" and inherited
 *     by a copy of a copy. It survives renaming and the deletion of the original. Same client only: a copy re-used
 *     for another client is a new deal;
 *   • the « (copy)» suffix the app's "duplicate" has always added (older copies, no `copyOf`).
 *  Estimates with the very same client and project but no copy mark are separate jobs when each became its own project
 *  (linked to different statements); otherwise they are treated as versions of one job — the careful side: a missed
 *  observation only delays a suggestion, a double-counted one would invent a habit.
 *  Of several versions the one that became the project is kept, else the one that went furthest, else the latest.
 *  Stages come from statements resolved against the WHOLE saved list, so a project linked to estimate A never marks B. */
export function independentEstimates(saved:SavedCalc[],opt:{excludeId?:string|null;statements?:Statement[]}={}):{picked:SavedCalc[];stage:Map<string,RateStage>}{
  const all=(saved||[]).filter(s=>s&&s.id);
  const byId=new Map(all.map(s=>[s.id,s]));
  const stage=new Map<string,RateStage>();const linked=new Set<string>();
  for(const s of all)stage.set(s.id,s.shareToken?"sent":"draft");
  for(const st of opt.statements||[]){
    const c=findCalcFor(st,all);if(!c)continue;
    linked.add(c.id);
    // the same status the rest of the app shows: explicit "done", or automatic when the project is fully paid
    const v:RateStage=isDone(st)?"done":"project";
    if(RANK[v]>RANK[stage.get(c.id)||"draft"])stage.set(c.id,v);
  }
  // Copy group: `copyOf` names the estimate the chain of copies started from. It is an id only — the group stays
  // together when that estimate is deleted or when any member is renamed. Older data may point at the direct
  // parent instead; the chain is then followed as far as it still exists.
  const groupId=(s:SavedCalc)=>{let r=s.copyOf||s.id;for(let i=0;i<20;i++){const up=byId.get(r);if(!up||!up.copyOf||up.copyOf===r)break;r=up.copyOf}return r};
  // Estimates are one job when (same client) and (same copy group OR same project name, « (copy)» suffix aside).
  const parent=new Map<string,string>();
  const find=(x:string):string=>{let r=x;while(parent.get(r)!==r)r=parent.get(r)!;parent.set(x,r);return r};
  const owner=new Map<string,string>();
  for(const s of all)parent.set(s.id,s.id);
  for(const s of all){
    const keys=["g:"+norm(s.client)+"|"+groupId(s)];
    if(norm(s.client)&&baseProject(s.project))keys.push("cp:"+norm(s.client)+"|"+baseProject(s.project));
    for(const k of keys){const o=owner.get(k);if(o===undefined)owner.set(k,s.id);else parent.set(find(s.id),find(o))}
  }
  const groups=new Map<string,SavedCalc[]>();
  for(const s of all){const k=find(s.id);const g=groups.get(k)||[];g.push(s);groups.set(k,g)}
  const better=(a:SavedCalc,b:SavedCalc)=>{const x=RANK[stage.get(a.id)||"draft"],y=RANK[stage.get(b.id)||"draft"];return x>y||(x===y&&String(a.updatedAt||"")>String(b.updatedAt||""))};
  const picked:SavedCalc[]=[];
  for(const g of groups.values()){
    const own=g.filter(s=>linked.has(s.id));
    // each one that became its own project is its own job; with none linked, one version stands for the job
    const open=!!opt.excludeId&&g.some(s=>s.id===opt.excludeId);
    if(own.length){for(const s of own)if(s.id!==opt.excludeId)picked.push(s)}
    // versions of one job: one stands for it — and none, when the open estimate itself is one of them
    else if(!open)picked.push(g.reduce((a,b)=>better(b,a)?b:a));
  }
  return {picked,stage};
}
export function rateObservations(saved:SavedCalc[],opt:{excludeId?:string|null;statements?:Statement[]}={}):RateObs[]{
  const {picked,stage}=independentEstimates(saved,opt);
  const out:RateObs[]=[];
  for(const s of picked){
    const loc=s.locationMultiplier??1,fin=s.includeFinish!==false;
    const agg=new Map<string,{qty:number;base:number;labor:number;own:boolean;min:boolean;uq:number;ub:number;oq:number;ob:number;name:string;taskId:string;unit:string}>();
    const items=evidenceItems(s);
    for(const li of items){
      const qty=Number(li.quantity)||0;
      // the generated material purchasing fee follows the materials subtotal — it is not a labor rate
      if(!li.taskId||li.taskId==="CUSTOM"||isMatFeeItem(li)||qty<=0||li.optional)continue;
      const c=computeCalcLine(li,loc,fin);
      if(!(c.labor>0))continue;
      const diff=(li.difficultyMultipliers&&li.difficultyMultipliers[li.difficulty])||1;
      const plain=qty*(Number(li.laborRate)||0)*diff*(Number(loc)||1);const topped=c.labor>plain+0.005;
      const k=rateKey(li.taskId,li.unit);
      const x=agg.get(k)||{qty:0,base:0,labor:0,own:false,min:false,uq:0,ub:0,oq:0,ob:0,name:li.name||"",taskId:li.taskId,unit:String(li.unit||"")};
      x.qty+=qty;x.base+=qty*(Number(li.laborRate)||0);x.labor+=c.labor;x.own=x.own||!!li.laborOwn;x.min=x.min||topped;
      if(!topped&&Number(li.laborRate)>0){x.uq+=qty;x.ub+=qty*Number(li.laborRate)}
      if(li.laborOwn&&!topped&&Number(li.laborRate)>0){x.oq+=qty;x.ob+=qty*Number(li.laborRate)}
      agg.set(k,x);
    }
    if(!agg.size)continue;
    const t=computeCalcTotals(items,loc,fin);const v=Math.max(0,Number(s.discountValue)||0);
    const disc=t.labor>0?Math.min(s.discountType==="amount"?v:t.labor*v/100,t.labor)/t.labor:0;
    for(const [key,x] of agg)out.push({key,taskId:x.taskId,unit:x.unit,name:x.name,estimateId:s.id,date:String(s.updatedAt||""),client:s.client||"",project:s.project||"",
      base:r2(x.uq>0?x.ub/x.uq:x.base/x.qty),charged:r2(x.labor/x.qty),own:x.own,ownBase:x.oq>0?r2(x.ob/x.oq):null,minTopUp:x.uq===0,minPartial:x.min&&x.uq>0,discount:Math.round(disc*1000)/1000,stage:stage.get(s.id)||"draft"});
  }
  return out.sort((a,b)=>b.date.localeCompare(a.date));
}

const median=(a:number[])=>{const r=[...a].sort((x,y)=>x-y);const m=r.length>>1;return r.length?(r.length%2?r[m]:(r[m-1]+r[m])/2):0};

export type RateIntel={
  key:string;taskId:string;unit:string;
  /** rate in the price list now; null when the job is not in the list or its unit differs */
  current:number|null;
  /** how many independent estimates had this job */
  count:number;
  /** median and range of the base rate; null when there is no history at all */
  median:number|null;min:number|null;max:number|null;
  last:string;
  byStage:Record<RateStage,number>;
  /** fewer than 3 estimates: shown, but said plainly to be too little to rely on */
  enough:boolean;
  /** estimates where a minimum price decided the line (kept in the list, left out of median and range) */
  minTopUps:number;
  obs:RateObs[];
};
export const ENOUGH=3;

export function rateIntel(obs:RateObs[],prices:PriceRule[]):Map<string,RateIntel>{
  const by=new Map<string,RateObs[]>();
  for(const o of obs){const a=by.get(o.key)||[];a.push(o);by.set(o.key,a)}
  const out=new Map<string,RateIntel>();
  for(const [key,a] of by){
    const p=prices.find(x=>x.id===a[0].taskId);
    const used=a.filter(o=>!o.minTopUp);const rates=used.map(o=>o.base);
    const byStage:Record<RateStage,number>={draft:0,sent:0,project:0,done:0};for(const o of a)byStage[o.stage]++;
    out.set(key,{key,taskId:a[0].taskId,unit:a[0].unit,current:p&&String(p.unit)===a[0].unit?r2(p.rate):null,count:a.length,
      median:rates.length?r2(median(rates)):null,min:rates.length?r2(Math.min(...rates)):null,max:rates.length?r2(Math.max(...rates)):null,
      last:a.map(o=>o.date).sort().slice(-1)[0]||"",byStage,enough:used.length>=ENOUGH,minTopUps:a.length-used.length,obs:a});
  }
  return out;
}

export type RateProposal={
  key:string;taskId:string;unit:string;name:string;
  current:number;suggested:number;direction:"up"|"down";
  /** the hand-typed rates the suggestion rests on, newest first */
  basis:RateObs[];
  /** identity of this exact suggestion: a rejection hides it until the evidence changes */
  sig:string;
};
const roundRate=(n:number)=>n>=20?Math.round(n):n>=5?Math.round(n*2)/2:Math.round(n*100)/100;
/** hand-typed rates must differ from the list by at least this much to count as "I price this differently" */
export const MIN_SHIFT=0.05;
/** …and agree with each other within this spread (max−min over median) to count as one habit */
export const MAX_SPREAD=0.25;

/** "You typed a similar rate by hand in 3+ different estimates — update the price list?"
 *  Only a suggestion: nothing is changed here. Rules:
 *  • only rates typed by hand, in independent estimates, same unit as the price list;
 *  • only the hand-typed lines themselves count (a job that also has an automatic line is not averaged with it);
 *  • lines where a minimum price decided the total are ignored; the rate is the one before difficulty and region,
 *    and an estimate discount does not lower it (a discount is a deal with one client, not a price);
 *  • the newest hand-typed rate must belong to the group — an old habit he has since dropped is not suggested. */
export function rateProposals(obs:RateObs[],prices:PriceRule[],dismissed:Record<string,unknown>={}):RateProposal[]{
  const by=new Map<string,RateObs[]>();
  for(const o of obs){if(o.ownBase===null||!(o.ownBase>0))continue;const a=by.get(o.key)||[];a.push(o);by.set(o.key,a)}
  const out:RateProposal[]=[];
  for(const [key,all] of by){
    const p=prices.find(x=>x.id===all[0].taskId);
    if(!p||String(p.unit)!==all[0].unit||!(Number(p.rate)>0))continue;
    const cur=Number(p.rate);const a=[...all].sort((x,y)=>y.date.localeCompare(x.date)).slice(0,6);
    const side=(o:RateObs)=>o.ownBase!>=cur*(1+MIN_SHIFT)?1:o.ownBase!<=cur*(1-MIN_SHIFT)?-1:0;
    const dir=side(a[0]);if(!dir)continue;
    const grp=a.filter(o=>side(o)===dir);
    if(grp.length<ENOUGH)continue;
    const rates=grp.map(o=>o.ownBase!);const med=median(rates);
    if(!(med>0)||(Math.max(...rates)-Math.min(...rates))/med>MAX_SPREAD)continue;
    const suggested=roundRate(med);
    if(Math.abs(suggested-cur)/cur<MIN_SHIFT)continue;
    const sig=[key,suggested,grp.length,grp[0].estimateId].join("|");
    if(dismissed[sig])continue;
    out.push({key,taskId:p.id,unit:all[0].unit,name:p.name||all[0].name,current:r2(cur),suggested,direction:dir>0?"up":"down",basis:grp,sig});
  }
  return out.sort((x,y)=>y.basis[0].date.localeCompare(x.basis[0].date));
}

/** The price list with one accepted rate. Only that job's labor rate changes. Its low–high range is widened just
 *  enough to hold the new rate: `validPrice` (lib/priceCatalog.ts) refuses a rate outside its own range, so without
 *  this the save would be rejected — the same rule the app already uses when it migrates rates (QuoteCraftApp,
 *  `rateMin:Math.min(…)`, `rateMax:Math.max(…)`). The range is never narrowed and no other field is touched;
 *  materials, other jobs and every saved estimate stay as they are. Returns the same array when nothing applies. */
export function applyRate(prices:PriceRule[],taskId:string,rate:number):PriceRule[]{
  const v=r2(rate);
  if(!(v>0)||!isFinite(v)||!prices.some(p=>p.id===taskId))return prices;
  return prices.map(p=>{
    if(p.id!==taskId)return p;
    const n:PriceRule={...p,aliases:[...(p.aliases||[])],rate:v};
    if(typeof p.rateMin==="number")n.rateMin=Math.min(p.rateMin,v);
    if(typeof p.rateMax==="number")n.rateMax=Math.max(p.rateMax,v);
    return n;
  });
}

// Rejected suggestions: kept on this device per account (no database change). Keyed by account id so two
// companies using one phone never see each other's decisions.
const DKEY=(uid:string)=>"qc-price-intel:"+uid;
export function loadDismissed(uid:string|null|undefined):Record<string,string>{
  if(!uid||typeof localStorage==="undefined")return {};
  try{const v=JSON.parse(localStorage.getItem(DKEY(uid))||"{}");return v&&typeof v==="object"&&!Array.isArray(v)?v:{}}catch{return {}}
}
export function saveDismissed(uid:string|null|undefined,d:Record<string,string>){
  if(!uid||typeof localStorage==="undefined")return;
  try{const e=Object.entries(d).sort((a,b)=>String(b[1]).localeCompare(String(a[1]))).slice(0,200);localStorage.setItem(DKEY(uid),JSON.stringify(Object.fromEntries(e)))}catch{}
}

/** "Is this line priced under my usual?" — one rule for the hint, same data as the history sheet.
 *  Compares BASE rates (before difficulty and region), needs ENOUGH independent estimates, ignores estimates where a
 *  minimum price decided the line. Returns the percent below the median (0 = nothing to flag). */
export const BELOW_USUAL=0.15;
export function belowUsual(intel:RateIntel|undefined,lineBaseRate:number):number{
  if(!intel||!intel.enough||!(intel.median!>0)||!(lineBaseRate>0))return 0;
  return lineBaseRate<intel.median!*(1-BELOW_USUAL)?Math.round((1-lineBaseRate/intel.median!)*100):0;
}

// ── Saving one accepted rate, safely ─────────────────────────────────────────────────────────────────────────
export type RateChange={taskId:string;unit:string;/** the price-list rate the suggestion was computed against */expected:number;rate:number};
export type RateCheck={ok:true;next:PriceRule[]}|{ok:false;reason:"bad"|"missing"|"unit"|"stale"};
const validRule=(p:PriceRule)=>{const lo=p.rateMin??p.rate,hi=p.rateMax??p.rate;return [p.rate,lo,hi].every(n=>Number.isFinite(n)&&n>=0)&&lo<=p.rate&&p.rate<=hi};
/** Re-check a change against a price list (the fresh one from the server): the job still exists, in the same unit,
 *  at the rate the owner was shown, and the result is a valid price. */
export function checkRateChange(list:PriceRule[],c:RateChange):RateCheck{
  const v=Number(c.rate);
  if(!Number.isFinite(v)||v<=0||v>1e6)return {ok:false,reason:"bad"};
  const p=list.find(x=>x.id===c.taskId);
  if(!p)return {ok:false,reason:"missing"};
  if(String(p.unit)!==String(c.unit))return {ok:false,reason:"unit"};
  if(Math.abs((Number(p.rate)||0)-c.expected)>0.005)return {ok:false,reason:"stale"};
  const next=applyRate(list,c.taskId,v);
  const n=next.find(x=>x.id===c.taskId);
  if(next===list||!n||!validRule(n)||next.some(x=>!validRule(x)))return {ok:false,reason:"bad"};
  return {ok:true,next};
}
/** What the saver needs from storage. `read` returns the rows exactly as stored. `write` must change the row ONLY if
 *  it is still the version that was read (compare-and-swap on `version`) and report whether the server confirmed it. */
export type PricePort={
  read():Promise<{list:PriceRule[];version:string|null}>;
  write(next:PriceRule[],version:string|null):Promise<boolean>;
};
export type SaveRateResult={ok:true;list:PriceRule[];stored:PriceRule[]}|{ok:false;reason:"bad"|"missing"|"unit"|"stale"|"conflict"|"error";list?:PriceRule[];detail?:string};
/** Read the latest price list, re-check the change against it, change that one rate, write only if nobody saved
 *  in between. Success is reported only when the server confirmed the write.
 *  `view` is how the app presents stored rows (catalog defaults merged in). The change is CHECKED against the view —
 *  what the owner sees — but WRITTEN into the stored rows themselves: every other row goes back byte for byte
 *  (a category, a material price or any field another device saved is not normalised away), and the changed row keeps
 *  all its own fields. A job that exists only as a catalog default gets its row added. */
export async function saveRate(port:PricePort,c:RateChange,view:(stored:PriceRule[])=>PriceRule[]=x=>x):Promise<SaveRateResult>{
  let cur:{list:PriceRule[];version:string|null};
  try{cur=await port.read()}catch(e){return {ok:false,reason:"error",detail:e instanceof Error?e.message:String(e)}}
  const stored=Array.isArray(cur.list)?cur.list:[];
  const seen=view(stored);
  const chk=checkRateChange(seen,c);
  if(!chk.ok)return {ok:false,reason:chk.reason,list:seen};
  const has=stored.some(p=>p&&p.id===c.taskId);
  const next=has?applyRate(stored,c.taskId,c.rate):[...stored,chk.next.find(p=>p.id===c.taskId)!];
  const row=next.find(p=>p&&p.id===c.taskId);
  if(next===stored||!row||!validRule(row))return {ok:false,reason:"bad",list:seen};
  let done=false;
  try{done=await port.write(next,cur.version)}catch(e){return {ok:false,reason:"error",detail:e instanceof Error?e.message:String(e)}}
  return done===true?{ok:true,list:view(next),stored:next}:{ok:false,reason:"conflict"};
}

/** Copy provenance belongs to the saved estimate: carry it from the stored version into every re-save. */
export function copyProvenance(prev:{copyOf?:string}|null|undefined):{copyOf?:string}{
  return prev&&typeof prev.copyOf==="string"&&prev.copyOf?{copyOf:prev.copyOf}:{};
}
