// Personal Price Intelligence: what the owner's own saved estimates say about each labor rate.
// One engine for the "usual price" hint, the rate history sheet and the "update my price list?" suggestions
// (and later for plan-vs-fact and the assistant). Pure functions: nothing here saves, calls AI or changes a price.
//
// A rate here is always LABOR per unit. `base` is the rate typed in the line (before difficulty and region),
// so it compares directly with the price list; `charged` is what the client's line really carried per unit.
import type {SavedCalc} from "./calcTypes";
import type {PriceRule} from "./types";
import type {Statement} from "./statement";
import {computeCalcLine,computeCalcTotals} from "./calcEngine";
import {findCalcFor} from "./priceHistory";

export type RateStage="draft"|"sent"|"project"|"done";
export type RateObs={
  key:string;taskId:string;unit:string;name:string;
  estimateId:string;date:string;client:string;project:string;
  /** labor rate per unit before difficulty and region (qty-weighted inside one estimate) */
  base:number;
  /** labor the line carried per unit: difficulty, region and minimum-price top-up included, discount not */
  charged:number;
  /** the owner typed a rate by hand in at least one line of this job */
  own:boolean;
  /** the hand-typed rate itself (lines typed by hand only, qty-weighted; lines decided by a minimum price left out);
   *  null when no line of this job was typed by hand. Suggestions rest on this, never on a mix with automatic lines. */
  ownBase:number|null;
  /** a minimum job price topped the line up, so the rate did not decide the price */
  minTopUp:boolean;
  /** estimate-level discount on labor, 0..1 */
  discount:number;
  stage:RateStage;
};
const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
const norm=(x:unknown)=>String(x||"").trim().toLowerCase();
export const rateKey=(taskId:string,unit:unknown)=>taskId+"|"+String(unit||"");

const RANK:Record<RateStage,number>={draft:0,sent:1,project:2,done:3};
/** «Kitchen (copy) (copy)» is the same job as «Kitchen»: the app's own "duplicate" adds that suffix. */
const baseProject=(x:unknown)=>norm(x).replace(/(\s*\((copy|копія)\))+$/g,"").trim();

/** One observation per job per INDEPENDENT estimate.
 *  Saving the same estimate again is the same estimate (same id). Copies made for the same client and project
 *  (including the app's «… (copy)» duplicates) count once: the version that went furthest (project > sent > draft),
 *  then the latest. Custom and optional lines are left out.
 *  Stages come from statements resolved against the WHOLE saved list, so a project linked to estimate A never
 *  marks its look-alike B. */
export function rateObservations(saved:SavedCalc[],opt:{excludeId?:string|null;statements?:Statement[]}={}):RateObs[]{
  const all=(saved||[]).filter(s=>s&&s.id);
  const stage=new Map<string,RateStage>();
  for(const s of all)stage.set(s.id,s.shareToken?"sent":"draft");
  for(const st of opt.statements||[]){
    const c=findCalcFor(st,all);if(!c)continue;
    const v:RateStage=st.status==="done"?"done":"project";
    if(RANK[v]>RANK[stage.get(c.id)||"draft"])stage.set(c.id,v);
  }
  const pick=new Map<string,SavedCalc>();
  for(const s of all){
    if(opt.excludeId&&s.id===opt.excludeId)continue;
    const k=norm(s.client)&&baseProject(s.project)?"cp:"+norm(s.client)+"|"+baseProject(s.project):"id:"+s.id;
    const cur=pick.get(k);
    const a=RANK[stage.get(s.id)||"draft"],b=cur?RANK[stage.get(cur.id)||"draft"]:-1;
    if(!cur||a>b||(a===b&&String(s.updatedAt||"")>String(cur.updatedAt||"")))pick.set(k,s);
  }
  const out:RateObs[]=[];
  for(const s of pick.values()){
    const loc=s.locationMultiplier??1,fin=s.includeFinish!==false;
    const agg=new Map<string,{qty:number;base:number;labor:number;own:boolean;min:boolean;oq:number;ob:number;name:string;taskId:string;unit:string}>();
    for(const li of s.items||[]){
      const qty=Number(li.quantity)||0;
      if(!li.taskId||li.taskId==="CUSTOM"||qty<=0||li.optional)continue;
      const c=computeCalcLine(li,loc,fin);
      if(!(c.labor>0))continue;
      const diff=(li.difficultyMultipliers&&li.difficultyMultipliers[li.difficulty])||1;
      const plain=qty*(Number(li.laborRate)||0)*diff*(Number(loc)||1);const topped=c.labor>plain+0.005;
      const k=rateKey(li.taskId,li.unit);
      const x=agg.get(k)||{qty:0,base:0,labor:0,own:false,min:false,oq:0,ob:0,name:li.name||"",taskId:li.taskId,unit:String(li.unit||"")};
      x.qty+=qty;x.base+=qty*(Number(li.laborRate)||0);x.labor+=c.labor;x.own=x.own||!!li.laborOwn;x.min=x.min||topped;
      if(li.laborOwn&&!topped&&Number(li.laborRate)>0){x.oq+=qty;x.ob+=qty*Number(li.laborRate)}
      agg.set(k,x);
    }
    if(!agg.size)continue;
    const t=computeCalcTotals(s.items||[],loc,fin);const v=Math.max(0,Number(s.discountValue)||0);
    const disc=t.labor>0?Math.min(s.discountType==="amount"?v:t.labor*v/100,t.labor)/t.labor:0;
    for(const [key,x] of agg)out.push({key,taskId:x.taskId,unit:x.unit,name:x.name,estimateId:s.id,date:String(s.updatedAt||""),client:s.client||"",project:s.project||"",
      base:r2(x.base/x.qty),charged:r2(x.labor/x.qty),own:x.own,ownBase:x.oq>0?r2(x.ob/x.oq):null,minTopUp:x.min,discount:Math.round(disc*1000)/1000,stage:stage.get(s.id)||"draft"});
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

/** The price list with one accepted rate. Only that job's labor rate changes (its range is widened to hold it);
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
