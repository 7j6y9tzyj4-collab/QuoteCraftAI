// Smart estimate checks (PR A): what the program itself can say about an estimate before it goes to the client,
// from the owner's own saved estimates and price list only. Pure functions: nothing here saves, calls AI, or changes
// an estimate. Each finding carries an `action` — what "Accept" would do to THIS estimate — and the money it would
// change, worked out by recomputing the whole estimate with the app's own formulas (minimum prices, region, discount).
//
// History is the owner's other INDEPENDENT estimates: the open estimate and its copies/versions are left out
// (the same grouping rule as price history, lib/priceIntel.ts), so an estimate never confirms itself.
import type {CalcItem,SavedCalc} from "./calcTypes";
import type {PriceRule} from "./types";
import type {Statement} from "./statement";
import {computeCalcLine,computeCalcTotals} from "./calcEngine";
import {independentEstimates,rateObservations,rateIntel,rateKey,evidenceItems,BELOW_USUAL,ENOUGH,type RateIntel} from "./priceIntel";
import {tierItems,type Tiers} from "./tiers";
import {sanityCheck} from "./sanity";
import {isMatFeeItem,matFeePctOfLine,syncMatFee} from "./matFee";
import {planForecast,validPlan,type HoursPlan,type LaborPrefs} from "./laborPlan";

/** a rate this much above the usual one is mentioned (information only) */
export const ABOVE_USUAL=0.25;
/** a total quantity this many times above or below the usual one is worth a look */
export const QTY_FACTOR=3;
/** a job that came with another one in at least this share of past estimates is a "usual companion" */
export const COMPANION_SHARE=0.7;
/** a discount this much above the usual one (relative) is worth a look */
export const DISCOUNT_OVER=0.25;
const MAX_COMPANIONS=5;
/** estimates are similar when this share of all their jobs is common */
export const SIMILAR=0.2;

export type CheckLevel="important"|"check"|"info";
/** fact = read from data; forecast = money worked out from history; assumption = a guess worth checking */
export type CheckKind="fact"|"forecast"|"assumption"|"no-data";
export type CheckSource="estimates"|"price-list"|"this-estimate";
export type CheckCode="rate-below-usual"|"rate-above-usual"|"rate-below-price-list"|"no-price"|"zero-labor"|"min-price"|
  "discount-above-usual"|"materials-share"|"duplicate-line"|"qty-unusual"|"unit-mismatch"|"companion-missing"|"potential-total"|
  "plan-below-target"|"plan-below-usual"|"owner-below-target"|"no-hours-plan";
export type CheckAction=
  |{type:"set-rate";lineId:string;rate:number}
  |{type:"add-line";item:CalcItem}
  |{type:"remove-line";lineId:string}
  |{type:"set-discount";discountType:"percent"|"amount";value:number}
  |{type:"none"};
export type Finding={
  /** stable: the same check on the same line keeps its id between runs and when lines are reordered */
  id:string;code:CheckCode;level:CheckLevel;kind:CheckKind;source:CheckSource;
  /** how many independent estimates the finding rests on (0 when it is about this estimate alone) */
  n:number;
  period:{from:string;to:string}|null;
  /** the line it is about; empty for the whole estimate */
  lineId:string;
  /** change of the estimate total if accepted (whole estimate recomputed); null when it cannot be worked out */
  delta:number|null;
  action:CheckAction;
  /** the numbers behind the texts */
  v:Record<string,string|number>;
};
export type CheckDraft={
  id?:string|null;copyOf?:string;client:string;project:string;items:CalcItem[];
  locationMultiplier:number;includeFinish?:boolean;discountType?:"percent"|"amount";discountValue?:number;tiers?:Tiers;updatedAt?:string;
  /** material purchasing fee % set on the estimate screen (the fee line follows it) */
  matFeePct?:number;
};
export type CheckContext={saved:SavedCalc[];prices:PriceRule[];statements?:Statement[]};

const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
const norm=(x:unknown)=>String(x||"").trim().toLowerCase().replace(/\s+/g," ");
const median=(a:number[])=>{const r=[...a].sort((x,y)=>x-y);const m=r.length>>1;return r.length?(r.length%2?r[m]:(r[m-1]+r[m])/2):0};
/** a job from the catalog; the generated material purchasing fee is not a job (it follows the materials subtotal) */
const isCatalog=(li:CalcItem)=>!!li.taskId&&li.taskId!=="CUSTOM"&&!isMatFeeItem(li);
const qtyOf=(li:CalcItem)=>Number(li.quantity)||0;
/** a line the owner marked as free on purpose: rate typed as 0 by hand, or the note says so */
/** explicit free-pricing words only («materials not included», «lead-free», «free-standing» are not) */
const FREE=/\b(free of charge|no charge|n\/c|complimentary|at no cost|for free)\b|безкоштовн|без оплати|в подарунок|у подарунок/i;
const deliberatelyFree=(li:CalcItem)=>(!!li.laborOwn&&!(Number(li.laborRate)>0))||FREE.test(String(li.note||""));

/** the lines that make the total: with Good / Better / Best — the chosen variant, otherwise the first one */
function totalItems(d:CheckDraft):CalcItem[]{
  const t=d.tiers;
  if(!t||!t.enabled)return d.items||[];
  const c=typeof t.chosen==="number"&&t.chosen>=0&&t.chosen<=2?t.chosen:0;
  return tierItems(d.items||[],t,c);
}
/** discount on labor, exactly as the estimate screen computes it */
function discountOf(d:CheckDraft,labor:number){
  const v=Math.max(0,Number(d.discountValue)||0);
  const raw=d.discountType==="amount"?v:labor*v/100;
  return Math.min(Math.round(raw*100)/100,labor);
}
/** the estimate total the client sees: lines (minimum prices, region, optional lines aside) minus the discount */
export function estimateTotal(d:CheckDraft):number{
  const t=computeCalcTotals(totalItems(d),d.locationMultiplier,d.includeFinish!==false);
  return r2(Math.max(0,t.lineTotal-discountOf(d,t.labor)));
}
/** what "Accept" does to the open estimate (a new draft; the input is not changed) */
export function applyCheckAction(d:CheckDraft,a:CheckAction):CheckDraft{
  let next:CheckDraft;
  switch(a.type){
    case "set-rate":next={...d,items:d.items.map(li=>li.id===a.lineId?{...li,laborRate:a.rate,laborOwn:true}:li)};break;
    case "add-line":next={...d,items:[...d.items,a.item]};break;
    case "remove-line":next={...d,items:d.items.filter(li=>li.id!==a.lineId)};break;
    case "set-discount":return {...d,discountType:a.discountType,discountValue:a.value};
    default:return d;
  }
  // the material purchasing fee line follows the materials subtotal, as the estimate screen keeps it (lib/matFee.ts)
  // the screen's own % when known (it also creates the line once materials appear), else the % in the line's name
  const fee=next.items.find(isMatFeeItem);
  const pct=typeof next.matFeePct==="number"?next.matFeePct:fee?matFeePctOfLine(fee.name):null;
  return pct!=null?{...next,items:syncMatFee(next.items,pct,next.locationMultiplier,next.includeFinish!==false)}:next;
}
const deltaOf=(d:CheckDraft,a:CheckAction):number|null=>{
  if(a.type==="none")return null;
  const x=r2(estimateTotal(applyCheckAction(d,a))-estimateTotal(d));
  return Math.abs(x)<0.005?null:x;
};
const periodOf=(dates:string[]):Finding["period"]=>{
  const a=dates.map(x=>String(x||"").slice(0,10)).filter(Boolean).sort();
  return a.length?{from:a[0],to:a[a.length-1]}:null;
};

/** the owner's other independent estimates (open estimate and its copies left out) and the rate history built from them */
function history(d:CheckDraft,ctx:CheckContext){
  const curId=d.id||"__current__";
  const me={...d,id:curId,updatedAt:d.updatedAt||"",total:0} as SavedCalc;
  const list=[...(ctx.saved||[]).filter(s=>s&&s.id&&s.id!==curId),me];
  const opt={excludeId:curId,statements:ctx.statements};
  const {picked}=independentEstimates(list,opt);
  return {picked,intel:rateIntel(rateObservations(list,opt),ctx.prices||[])};
}

/** per independent estimate: total quantity of each job (same unit), and the last line seen for it */
function jobsOf(s:SavedCalc){
  const m=new Map<string,{qty:number;line:CalcItem;minPriced:boolean;lines:number}>();
  const loc=s.locationMultiplier??1,fin=s.includeFinish!==false;
  for(const li of evidenceItems(s)){
    if(!isCatalog(li)||li.optional||!(qtyOf(li)>0))continue;
    // a line priced by its minimum: the quantity did not set the price (often a token «1» for a flat job)
    const c=computeCalcLine(li,loc,fin);const diff=(li.difficultyMultipliers&&li.difficultyMultipliers[li.difficulty])||1;
    const topped=c.labor>qtyOf(li)*(Number(li.laborRate)||0)*diff*(Number(loc)||1)+0.005;
    const k=rateKey(li.taskId,li.unit);const x=m.get(k)||{qty:0,line:li,minPriced:true,lines:0};x.qty+=qtyOf(li);x.lines++;x.minPriced=x.minPriced&&topped;m.set(k,x);
  }
  return m;
}

const LEVEL:Record<CheckLevel,number>={important:0,check:1,info:2};

export function estimateChecks(d:CheckDraft,ctx:CheckContext):Finding[]{
  const out:Finding[]=[];
  const items=(d.items||[]).filter(li=>li&&li.id);
  const live=items.filter(li=>!li.optional&&qtyOf(li)>0&&!isMatFeeItem(li));
  if(!live.length)return out;
  const loc=d.locationMultiplier,fin=d.includeFinish!==false;
  const {picked,intel}=history(d,ctx);
  const priceOf=(li:CalcItem)=>(ctx.prices||[]).find(p=>p.id===li.taskId);
  const add=(f:Omit<Finding,"delta">&{delta?:number|null})=>out.push({...f,delta:f.delta===undefined?deltaOf(d,f.action):f.delta});
  // fixes that raise the price on facts — one per line — for the "potential increase" total
  const raise=new Map<string,CheckAction>();

  // money of a line as the client sees it: with Good / Better / Best, the variant's materials (ids kept for actions)
  const shown=new Map(totalItems(d).map(li=>[li.id,li]));
  for(const li of live){
    const c=computeCalcLine(shown.get(li.id)||li,loc,fin);
    const p=isCatalog(li)?priceOf(li):undefined;
    const pRate=p&&String(p.unit)===String(li.unit)&&Number(p.rate)>0?Number(p.rate):0;
    const rate=Number(li.laborRate)||0;
    const free=deliberatelyFree(li);

    // unit differs from the same job in the price list
    if(p&&String(p.unit)!==String(li.unit))
      add({id:`unit-mismatch:${li.id}`,code:"unit-mismatch",level:"important",kind:"fact",source:"price-list",n:0,period:null,lineId:li.id,
        action:{type:"none"},v:{name:li.name,unit:String(li.unit),priceUnit:String(p.unit)}});

    // nothing charged for a line with a quantity
    if(!(c.lineTotal>0)&&!free){
      const action:CheckAction=pRate?{type:"set-rate",lineId:li.id,rate:pRate}:{type:"none"};
      add({id:`no-price:${li.id}`,code:"no-price",level:"important",kind:"fact",source:pRate?"price-list":"this-estimate",n:0,period:null,lineId:li.id,
        action,v:{name:li.name,qty:qtyOf(li),unit:String(li.unit),priceRate:pRate}});
      if(pRate)raise.set(li.id,action);
      continue;
    }
    // materials charged, labor zero although the price list has labor for this job (rate not typed as 0 by hand)
    if(!(c.labor>0)&&!free&&!li.laborOwn&&pRate){
      const action:CheckAction={type:"set-rate",lineId:li.id,rate:pRate};
      add({id:`zero-labor:${li.id}`,code:"zero-labor",level:"check",kind:"fact",source:"price-list",n:0,period:null,lineId:li.id,
        action,v:{name:li.name,priceRate:pRate,unit:String(li.unit)}});
      raise.set(li.id,action);
      continue;
    }

    // rate against the owner's own history
    const it:RateIntel|undefined=isCatalog(li)?intel.get(rateKey(li.taskId,li.unit)):undefined;
    let below=false;
    if(it&&it.enough&&it.median!>0&&rate>0){
      const used=it.obs.filter(o=>!o.minTopUp);
      const base={n:used.length,period:periodOf(used.map(o=>o.date)),lineId:li.id,source:"estimates" as const};
      if(rate<it.median!*(1-BELOW_USUAL)){
        below=true;
        const action:CheckAction={type:"set-rate",lineId:li.id,rate:it.median!};
        add({...base,id:`rate-below-usual:${li.id}`,code:"rate-below-usual",level:"important",kind:"fact",action,
          v:{name:li.name,rate,usual:it.median!,min:it.min!,max:it.max!,unit:String(li.unit),qty:qtyOf(li),pct:Math.round((1-rate/it.median!)*100)}});
        raise.set(li.id,action);
      }else if(rate>it.median!*(1+ABOVE_USUAL)){
        add({...base,id:`rate-above-usual:${li.id}`,code:"rate-above-usual",level:"info",kind:"fact",action:{type:"none"},
          delta:deltaOf(d,{type:"set-rate",lineId:li.id,rate:it.median!}),
          v:{name:li.name,rate,usual:it.median!,min:it.min!,max:it.max!,unit:String(li.unit),pct:Math.round((rate/it.median!-1)*100)}});
      }
    }
    // a hand-typed rate below the price list — information, the owner may mean it
    if(!below&&li.laborOwn&&rate>0&&pRate&&rate<pRate)
      add({id:`rate-below-price-list:${li.id}`,code:"rate-below-price-list",level:"info",kind:"fact",source:"price-list",n:0,period:null,lineId:li.id,
        action:{type:"set-rate",lineId:li.id,rate:pRate},v:{name:li.name,rate,priceRate:pRate,unit:String(li.unit)}});

    // a minimum price decided the line
    const diff=(li.difficultyMultipliers&&li.difficultyMultipliers[li.difficulty])||1;
    const plain=qtyOf(li)*rate*diff*(Number(loc)||1);
    if(c.labor>plain+0.005)
      add({id:`min-price:${li.id}`,code:"min-price",level:"info",kind:"fact",source:"this-estimate",n:0,period:null,lineId:li.id,
        action:{type:"none"},delta:null,v:{name:li.name,min:Number(li.minPrice)||0,topUp:r2(c.labor-plain)}});
  }

  // the same line twice: same job, unit, name, note and variants (different rooms or notes are different lines)
  const seen=new Map<string,CalcItem>();
  for(const li of live){
    const k=[li.taskId||"",String(li.unit),norm(li.name),norm(li.note),(li.tiers||[]).slice().sort().join(",")].join("|");
    const first=seen.get(k);
    if(!first){seen.set(k,li);continue}
    add({id:`duplicate-line:${li.id}`,code:"duplicate-line",level:"info",kind:"assumption",source:"this-estimate",n:0,period:null,lineId:li.id,
      action:{type:"remove-line",lineId:li.id},v:{name:li.name,firstId:first.id}});
  }

  // quantity far from the usual one (totals per job across lines, so a job split by rooms is compared whole)
  const hist=picked.map(s=>({s,jobs:jobsOf(s)}));
  const curQty=new Map<string,{qty:number;lines:CalcItem[]}>();
  // with Good / Better / Best the same variant rule as history (alternatives are not added up)
  const curEvidence=evidenceItems({...d,id:d.id||"__current__",updatedAt:"",total:0} as SavedCalc).filter(li=>!li.optional&&qtyOf(li)>0);
  for(const li of curEvidence){if(!isCatalog(li))continue;const k=rateKey(li.taskId,li.unit);const x=curQty.get(k)||{qty:0,lines:[]};x.qty+=qtyOf(li);x.lines.push(li);curQty.set(k,x)}
  for(const [k,x] of curQty){
    // only estimates where the quantity really set the price are comparable
    const past=hist.filter(h=>h.jobs.has(k)&&!h.jobs.get(k)!.minPriced);
    if(past.length<ENOUGH)continue;
    const qs=past.map(h=>h.jobs.get(k)!.qty);const med=median(qs);
    if(!(med>0))continue;
    if(x.qty>=med*QTY_FACTOR||x.qty<=med/QTY_FACTOR)
      add({id:`qty-unusual:${k}`,code:"qty-unusual",level:"check",kind:"assumption",source:"estimates",n:past.length,
        period:periodOf(past.map(h=>h.s.updatedAt)),lineId:x.lines.length===1?x.lines[0].id:"",action:{type:"none"},delta:null,
        v:{name:x.lines[0].name,qty:r2(x.qty),usual:r2(med),min:r2(Math.min(...qs)),max:r2(Math.max(...qs)),unit:String(x.lines[0].unit),lines:x.lines.length}});
  }

  // a job that was in most of the owner's SIMILAR estimates (sharing a good part of the same jobs), missing here.
  // Similar = jobs in common ÷ jobs in either ≥ SIMILAR; a small repair is not compared with full remodels.
  const hereTasks=new Set(items.map(li=>li.taskId).filter(Boolean));
  const mine=new Set(curQty.keys());
  const similar=hist.filter(h=>{let both=0;for(const k of h.jobs.keys())if(mine.has(k))both++;const any=mine.size+h.jobs.size-both;return any>0&&both/any>=SIMILAR});
  if(similar.length>=ENOUGH){
    const count=new Map<string,number>();
    for(const h of similar)for(const yk of h.jobs.keys())if(!hereTasks.has(yk.split("|")[0]))count.set(yk,(count.get(yk)||0)+1);
    const comps=[...count].map(([yk,co])=>({yk,co,share:co/similar.length})).filter(c=>c.share>=COMPANION_SHARE)
      .sort((a,b)=>b.share-a.share||b.co-a.co||a.yk.localeCompare(b.yk));
    const done=new Set<string>();
    for(const c of comps){
      const yTask=c.yk.split("|")[0];if(done.has(yTask))continue;done.add(yTask);if(done.size>MAX_COMPANIONS)break;
      const withY=similar.filter(h=>h.jobs.has(c.yk)).sort((a,b)=>String(b.s.updatedAt).localeCompare(String(a.s.updatedAt)));
      const yIntel=intel.get(c.yk);
      // a usual rate only on the same evidence as the rate checks (3+ estimates priced by rate, not by a minimum)
      const usual=yIntel&&yIntel.enough&&yIntel.median!=null&&yIntel.median>0?yIntel.median:null;
      // the quantity can be told only when, every time, it was the same
      const qs=withY.map(h=>h.jobs.get(c.yk)!.qty);const sameQty=qs.every(q=>Math.abs(q-qs[0])<1e-9)?qs[0]:0;
      // the saved line itself, not the variant-scaled copy (the destination applies its own variant multiplier)
      const seen0=withY[0].jobs.get(c.yk)!.line;const last=(withY[0].s.items||[]).find(li=>li.id===seen0.id)||seen0;
      // one copied line can stand for the job only when it was one line every time (fixed charges are per line)
      const single=withY.every(h=>h.jobs.get(c.yk)!.lines===1);
      const action:CheckAction=sameQty&&usual!=null&&single
        ?{type:"add-line",item:{...last,id:`chk-${c.yk.replace(/[^a-z0-9_]/gi,"_")}`,quantity:sameQty,laborRate:usual,laborOwn:true,optional:false,tiers:undefined,note:""}}
        :{type:"none"};
      add({id:`companion-missing:${yTask}`,code:"companion-missing",level:"check",kind:"assumption",source:"estimates",n:similar.length,
        period:periodOf(withY.map(h=>h.s.updatedAt)),lineId:"",action,
        v:{name:last.name,co:c.co,nx:similar.length,usual:usual??0,unit:c.yk.split("|")[1],qty:sameQty,mat:r2(Number(last.materialRate)||0)}});
    }
  }

  // discount larger than the owner's usual one
  const tNow=computeCalcTotals(totalItems(d),loc,fin);
  const discNow=tNow.labor>0?discountOf(d,tNow.labor)/tNow.labor:0;
  if(discNow>0){
    const past=picked.map(s=>{const its=evidenceItems(s);const t=computeCalcTotals(its,s.locationMultiplier??1,s.includeFinish!==false);
      return {s,f:t.labor>0?discountOf({...s,items:its} as CheckDraft,t.labor)/t.labor:0}}).filter(x=>x.f>0);
    if(past.length>=ENOUGH){
      const med=median(past.map(x=>x.f));
      if(discNow>med*(1+DISCOUNT_OVER)){
        const action:CheckAction=d.discountType==="amount"
          ?{type:"set-discount",discountType:"amount",value:r2(med*tNow.labor)}
          :{type:"set-discount",discountType:"percent",value:Math.round(med*1000)/10};
        add({id:"discount-above-usual",code:"discount-above-usual",level:"check",kind:"fact",source:"estimates",n:past.length,
          period:periodOf(past.map(x=>x.s.updatedAt)),lineId:"",action,v:{now:Math.round(discNow*1000)/10,usual:Math.round(med*1000)/10}});
        raise.set("__discount__",action);
      }
    }
  }

  // materials share (lib/sanity.ts, unchanged rule), against the independent estimates only
  for(const s of sanityCheck({id:d.id||"__current__",project:d.project,items:totalItems(d),loc},picked.map(p=>({...p,items:evidenceItems(p)})))){
    add({id:`materials-share:${s.dir||"x"}`,code:"materials-share",level:s.level==="warn"?"check":"info",kind:"fact",source:"estimates",n:s.n||0,
      period:null,lineId:"",action:{type:"none"},delta:null,v:{dir:s.dir||"",pct:Math.round((s.mat||0)*100),usual:Math.round((s.usual||0)*100),pool:s.pool||"other"}});
  }

  // potential increase of the estimate total: every fact-based raise applied together, whole estimate recomputed once
  if(raise.size>=2){
    let next=d;for(const a of raise.values())next=applyCheckAction(next,a);
    const x=r2(estimateTotal(next)-estimateTotal(d));
    if(x>0.005)add({id:"potential-total",code:"potential-total",level:"info",kind:"forecast",source:"estimates",n:raise.size,period:null,lineId:"",
      action:{type:"none"},delta:x,v:{from:estimateTotal(d),to:estimateTotal(next),count:raise.size}});
  }

  const order:CheckCode[]=["no-price","unit-mismatch","rate-below-usual","zero-labor","discount-above-usual","companion-missing","qty-unusual",
    "materials-share","rate-below-price-list","duplicate-line","rate-above-usual","min-price","potential-total",
    "plan-below-usual","plan-below-target","owner-below-target","no-hours-plan"];
  const pos=new Map(items.map((li,i)=>[li.id,i]));
  return out.sort((a,b)=>LEVEL[a.level]-LEVEL[b.level]||order.indexOf(a.code)-order.indexOf(b.code)||(pos.get(a.lineId)??-1)-(pos.get(b.lineId)??-1)||a.id.localeCompare(b.id));
}

/** the estimate's labor the client pays: labor of the lines that make the total, after the discount */
export function estimateLabor(d:CheckDraft):number{
  const t=computeCalcTotals(totalItems(d),d.locationMultiplier,d.includeFinish!==false);
  return r2(Math.max(0,t.labor-discountOf(d,t.labor)));
}
/** PR C: what the planned crew hours mean against the owner's targets and finished projects. Forecasts only:
 *  without a plan typed by the owner nothing is worked out (hours derived from the price would only repeat the price). */
export function laborPlanChecks(d:CheckDraft&{hoursPlan?:HoursPlan},ctx:{prefs:LaborPrefs;finished:{median:number|null;n:number;from:string;to:string}}):Finding[]{
  const out:Finding[]=[];
  if(!(d.items||[]).some(li=>!li.optional&&qtyOf(li)>0))return out;
  const plan=d.hoursPlan;
  if(!validPlan(plan)){
    out.push({id:"no-hours-plan",code:"no-hours-plan",level:"info",kind:"no-data",source:"this-estimate",n:0,period:null,lineId:"",delta:null,action:{type:"none"},v:{}});
    return out;
  }
  const labor=estimateLabor(d);const f=planForecast(labor,plan,ctx.prefs);
  const per=ctx.finished.from?{from:ctx.finished.from,to:ctx.finished.to}:null;
  const base={source:"this-estimate" as const,lineId:"",action:{type:"none"} as CheckAction,kind:"forecast" as const};
  if(ctx.finished.median!=null&&f.revenuePerManHour<ctx.finished.median*(1-BELOW_USUAL))
    out.push({...base,id:"plan-below-usual",code:"plan-below-usual",level:"check",source:"estimates",n:ctx.finished.n,period:per,
      delta:r2(ctx.finished.median*plan.manHours-labor),v:{rate:f.revenuePerManHour,usual:ctx.finished.median,hours:plan.manHours,labor}});
  if(f.revenuePerManHour<ctx.prefs.targetPersonHour-0.005)
    out.push({...base,id:"plan-below-target",code:"plan-below-target",level:"check",n:0,period:null,
      delta:r2(ctx.prefs.targetPersonHour*plan.manHours-labor),v:{rate:f.revenuePerManHour,target:ctx.prefs.targetPersonHour,hours:plan.manHours,labor,fit:f.fitManHours}});
  if(f.ownerPresent&&f.ownerPerHour<ctx.prefs.ownerTargetHour-0.005)
    out.push({...base,id:"owner-below-target",code:"owner-below-target",level:"check",n:0,period:null,delta:null,
      v:{perHour:f.ownerPerHour,perDay:f.ownerPerDay,target:ctx.prefs.ownerTargetHour,targetDay:r2(ctx.prefs.ownerTargetHour*(f.ownerHoursPerDay||plan.hoursPerDay)),earn:f.ownerEarnings,helperCost:f.helperCost}});
  return out;
}

// ---- texts (Ukrainian / English) ----
const money=(n:number)=>{const a=Math.abs(n);return (n<0?"−":"")+"$"+a.toLocaleString("en-US",{minimumFractionDigits:a%1?2:0,maximumFractionDigits:2})};
const signed=(n:number)=>(n>0?"+":"")+money(n);
const U:Record<string,[string,string]>={sqft:["кв. фут","sq ft"],linear_ft:["пог. фут","lin ft"],each:["шт","each"],hour:["год","hour"],room:["кімн","room"]};
const unit=(u:unknown,en:boolean)=>{const k=norm(u);return U[k]?U[k][en?1:0]:String(u||"")};

export type CheckText={title:string;detail:string;formula:string};
export function checkText(f:Finding,en:boolean):CheckText{
  const v=f.v as Record<string,any>;const u=unit(v.unit,en);const L=(uk:string,e:string)=>en?e:uk;
  const nEst=(n:number)=>en?`${n} of your estimates`:`${n} твоїх кошторис${n%10===1&&n%100!==11?"і":"ах"}`;
  const per=f.period?` (${f.period.from} – ${f.period.to})`:"";
  switch(f.code){
    case "rate-below-usual":return {title:L(`${v.name}: ставка нижча за твою звичайну`,`${v.name}: rate below your usual`),
      detail:L(`${money(v.rate)}/${u} — у ${nEst(f.n)}${per} медіана ${money(v.usual)} (від ${money(v.min)} до ${money(v.max)}).`,`${money(v.rate)}/${u} — the median in ${nEst(f.n)}${per} is ${money(v.usual)} (${money(v.min)} to ${money(v.max)}).`),
      formula:L(`на ${v.pct}% нижче медіани; поріг ${Math.round(BELOW_USUAL*100)}%. Різниця — повний перерахунок кошторису зі ставкою ${money(v.usual)}.`,`${v.pct}% below the median; threshold ${Math.round(BELOW_USUAL*100)}%. Difference — the whole estimate recomputed at ${money(v.usual)}.`)};
    case "rate-above-usual":return {title:L(`${v.name}: ставка вища за звичайну`,`${v.name}: rate above your usual`),
      detail:L(`${money(v.rate)}/${u} — у ${nEst(f.n)}${per} медіана ${money(v.usual)}. Просто до відома.`,`${money(v.rate)}/${u} — the median in ${nEst(f.n)}${per} is ${money(v.usual)}. For information.`),
      formula:L(`на ${v.pct}% вище медіани; поріг ${Math.round(ABOVE_USUAL*100)}%.`,`${v.pct}% above the median; threshold ${Math.round(ABOVE_USUAL*100)}%.`)};
    case "rate-below-price-list":return {title:L(`${v.name}: ставка нижча за прайс`,`${v.name}: rate below your price list`),
      detail:L(`Введено вручну ${money(v.rate)}/${u}, у прайсі ${money(v.priceRate)}. Якщо це свідомо — відхили.`,`Typed by hand ${money(v.rate)}/${u}, price list ${money(v.priceRate)}. If on purpose — dismiss.`),
      formula:L(`ставка рядка < ставка прайсу`,`line rate < price-list rate`)};
    case "no-price":return {title:L(`${v.name}: рядок без ціни`,`${v.name}: line has no price`),
      detail:v.priceRate?L(`Кількість ${v.qty} ${u}, сума $0. У прайсі ${money(v.priceRate)}/${u}.`,`Quantity ${v.qty} ${u}, amount $0. Price list: ${money(v.priceRate)}/${u}.`)
        :L(`Кількість ${v.qty} ${u}, сума $0, а в прайсі ціни для цього рядка немає. Впиши ціну або познач рядок як безкоштовний.`,`Quantity ${v.qty} ${u}, amount $0, and the price list has no price for it. Enter a price or mark it free.`),
      formula:L(`кількість > 0, сума рядка = 0, не опційний і не позначений безкоштовним`,`quantity > 0, line amount = 0, not optional and not marked free`)};
    case "zero-labor":return {title:L(`${v.name}: праця $0`,`${v.name}: labor $0`),
      detail:L(`Рахуються лише матеріали. У прайсі праця ${money(v.priceRate)}/${u}.`,`Only materials are charged. Price-list labor: ${money(v.priceRate)}/${u}.`),
      formula:L(`праця рядка = 0, ставку не вводили вручну, у прайсі > 0`,`line labor = 0, rate not typed by hand, price list > 0`)};
    case "min-price":return {title:L(`${v.name}: спрацювала мінімальна ціна`,`${v.name}: minimum price applied`),
      detail:L(`Мінімум ${money(v.min)}, до праці додано ${money(v.topUp)}.`,`Minimum ${money(v.min)}; ${money(v.topUp)} added to labor.`),
      formula:L(`сума рядка < мінімальна ціна → доплата до мінімуму`,`line amount < minimum price → topped up`)};
    case "discount-above-usual":return {title:L(`Знижка більша, ніж зазвичай`,`Discount larger than usual`),
      detail:L(`Зараз ${v.now}% від праці, у ${nEst(f.n)}${per} медіана ${v.usual}%.`,`Now ${v.now}% of labor; the median in ${nEst(f.n)}${per} is ${v.usual}%.`),
      formula:L(`знижка ÷ праця; поріг +${Math.round(DISCOUNT_OVER*100)}% до медіани`,`discount ÷ labor; threshold +${Math.round(DISCOUNT_OVER*100)}% over the median`)};
    case "materials-share":{const pool=en?{bath:"bathroom",kitchen:"kitchen",other:"other"}[String(v.pool)]:{bath:"ванних",kitchen:"кухонних",other:"інших"}[String(v.pool)];
      return {title:v.dir==="low"?L(`Матеріалів менше, ніж зазвичай`,`Fewer materials than usual`):L(`Матеріалів більше, ніж зазвичай`,`More materials than usual`),
      detail:v.dir==="low"?L(`Матеріали ${v.pct}% від суми, у твоїх ${pool} кошторисах ~${v.usual}%. Перевір, чи нічого не забуто.`,`Materials are ${v.pct}% of the total; your ${pool} estimates ~${v.usual}%. Check nothing is missing.`)
        :L(`Матеріали ${v.pct}% від суми, у твоїх ${pool} кошторисах ~${v.usual}%. Може, щось задвоєно?`,`Materials are ${v.pct}% of the total; your ${pool} estimates ~${v.usual}%. Anything counted twice?`),
      formula:L(`(матеріали + витратні) ÷ (праця + матеріали + витратні), медіана схожих кошторисів`,`(materials + supplies) ÷ (labor + materials + supplies), median of similar estimates`)}}
    case "duplicate-line":return {title:L(`${v.name}: можливий повтор`,`${v.name}: possible duplicate`),
      detail:L(`Та сама робота, одиниця, назва і примітка вже є вище. Якщо це різні місця — додай примітку.`,`The same job, unit, name and note is already above. If these are different places, add a note.`),
      formula:L(`збіг: робота + одиниця + назва + примітка`,`match: job + unit + name + note`)};
    case "qty-unusual":return {title:L(`${v.name}: незвична кількість`,`${v.name}: unusual quantity`),
      detail:L(`${v.qty} ${u}${v.lines>1?` (разом у ${v.lines} рядках)`:""}. У ${nEst(f.n)}${per} зазвичай ${v.usual} ${u} (від ${v.min} до ${v.max}).`,`${v.qty} ${u}${v.lines>1?` (total of ${v.lines} lines)`:""}. In ${nEst(f.n)}${per} usually ${v.usual} ${u} (${v.min} to ${v.max}).`),
      formula:L(`у ${QTY_FACTOR}+ рази більше або менше за медіану`,`${QTY_FACTOR}× or more above or below the median`)};
    case "unit-mismatch":return {title:L(`${v.name}: інша одиниця`,`${v.name}: different unit`),
      detail:L(`У рядку ${unit(v.unit,false)}, у прайсі — ${unit(v.priceUnit,false)}. Сума може бути неправильна.`,`The line uses ${unit(v.unit,true)}, the price list ${unit(v.priceUnit,true)}. The amount may be wrong.`),
      formula:L(`одиниця рядка ≠ одиниця роботи в прайсі`,`line unit ≠ price-list unit`)};
    case "companion-missing":return {title:L(`Можливо, забуто: ${v.name}`,`Possibly missing: ${v.name}`),
      detail:L(`«${v.name}» був у ${v.co} з ${v.nx} твоїх схожих кошторисів${per}. Тут його немає.${v.usual?` Твоя звичайна ставка праці ${money(v.usual)}/${u}${v.mat?`, матеріали ${money(v.mat)}/${u}`:""}.`:""}${f.delta!=null?` Разом з регіоном і мінімумами: ${signed(f.delta)} до кошторису.`:""}${v.qty?"":" Кількість не підставляю — у минулому вона була різна."}`,
        `“${v.name}” was in ${v.co} of ${v.nx} of your similar estimates${per}. It is not here.${v.usual?` Your usual labor rate ${money(v.usual)}/${u}${v.mat?`, materials ${money(v.mat)}/${u}`:""}.`:""}${f.delta!=null?` With region and minimums: ${signed(f.delta)} to the estimate.`:""}${v.qty?"":" Quantity not filled in — it varied before."}`),
      formula:L(`є в ≥${Math.round(COMPANION_SHARE*100)}% схожих кошторисів (спільних робіт ≥${Math.round(SIMILAR*100)}%), щонайменше ${ENOUGH} схожі`,`in ≥${Math.round(COMPANION_SHARE*100)}% of similar estimates (≥${Math.round(SIMILAR*100)}% jobs in common), at least ${ENOUGH} similar`)};
    case "no-hours-plan":return {title:L(`Планових годин немає`,`No planned hours`),
      detail:L(`Заробіток за годину не прогнозую: впиши в параметрах кошторису людей, дні й години на день.`,`No earnings-per-hour forecast: enter people, days and hours a day in the estimate options.`),
      formula:L(`години, виведені з самої ціни, лише повторили б ціну — тому без плану цифр немає`,`hours derived from the price would only repeat the price — so no figures without a plan`)};
    case "plan-below-usual":return {title:L(`Плановий заробіток за годину нижчий за звичайний`,`Planned revenue per hour below your usual`),
      detail:L(`${money(v.rate)} за людино-годину (${money(v.labor)} ÷ ${v.hours} год). У ${f.n} завершених проєктах${per} медіана ${money(v.usual)}. Щоб вийти на неї: ${signed(f.delta||0)}.`,
        `${money(v.rate)} per man-hour (${money(v.labor)} ÷ ${v.hours} h). In ${f.n} finished projects${per} the median is ${money(v.usual)}. To reach it: ${signed(f.delta||0)}.`),
      formula:L(`робота після знижки ÷ планові людино-години; медіана завершених проєктів (робота ÷ записані години, від ${8} год); поріг ${Math.round(BELOW_USUAL*100)}%`,`labor after discount ÷ planned man-hours; median of finished projects (labor ÷ logged hours, ${8}+ h); threshold ${Math.round(BELOW_USUAL*100)}%`)};
    case "plan-below-target":return {title:L(`Нижче цільової ставки`,`Below your target rate`),
      detail:L(`${money(v.rate)} за людино-годину при цілі ${money(v.target)}. За ціллю ціна вміщає ~${v.fit} людино-год, а в плані ${v.hours}. Щоб вийти на ціль: ${signed(f.delta||0)}.`,
        `${money(v.rate)} per man-hour against a target of ${money(v.target)}. At the target the price holds ~${v.fit} man-hours; the plan has ${v.hours}. To reach the target: ${signed(f.delta||0)}.`),
      formula:L(`робота після знижки ÷ планові людино-години; ціль — з налаштувань`,`labor after discount ÷ planned man-hours; target from settings`)};
    case "owner-below-target":return {title:L(`Мій заробіток нижчий за ціль`,`My earnings below target`),
      detail:L(`За планом ${money(v.perHour)}/год (${money(v.perDay)} за день), ціль ${money(v.target)}/год (${money(v.targetDay)} за день). Мені за проєкт ${money(v.earn)} після оплати помічникам ${money(v.helperCost)}.`,
        `By the plan ${money(v.perHour)}/h (${money(v.perDay)} a day), target ${money(v.target)}/h (${money(v.targetDay)} a day). Mine for the project ${money(v.earn)} after helpers' pay ${money(v.helperCost)}.`),
      formula:L(`(робота − години помічників × їхня ставка) ÷ мої години; до інших витрат і податків`,`(labor − helper hours × their rate) ÷ my hours; before other costs and taxes`)};
    case "potential-total":return {title:L(`Потенційне збільшення вартості кошторису`,`Potential increase of the estimate total`),
      detail:L(`${signed(f.delta||0)}: ${money(v.from)} → ${money(v.to)}, якщо прийняти ${v.count} зауваження з цінами за фактами.`,`${signed(f.delta||0)}: ${money(v.from)} → ${money(v.to)} if the ${v.count} fact-based price findings are accepted.`),
      formula:L(`увесь кошторис перераховано один раз з усіма змінами (мінімальні ціни, регіон, знижка); кожен рядок враховано один раз`,`the whole estimate recomputed once with all changes (minimum prices, region, discount); each line counted once`)};
  }
}
export const CHECK_LABELS={
  uk:{important:"Важливо",check:"Перевір",info:"До відома",fact:"Факт",forecast:"Прогноз",assumption:"Припущення","no-data":"Недостатньо даних",accept:"Прийняти",dismiss:"Відхилити"},
  en:{important:"Important",check:"Check",info:"For information",fact:"Fact",forecast:"Forecast",assumption:"Assumption","no-data":"Not enough data",accept:"Accept",dismiss:"Dismiss"},
} as const;

// ---- what the owner did with a finding (kept per account and estimate on this device) ----
/** identity of a finding's evidence: when the numbers change, a dismissed or already-seen finding counts as new */
export const findingSig=(f:Finding)=>JSON.stringify([f.v,f.delta,f.action.type==="set-rate"?f.action.rate:f.action.type==="set-discount"?f.action.value:null]);
export type CheckMemo={dismissed:Record<string,string>;seen:Record<string,string>};
const CKEY=(uid:string)=>"qc-est-checks:"+uid;
const empty=():CheckMemo=>({dismissed:{},seen:{}});
export function loadCheckMemo(uid:string|null|undefined,estKey:string):CheckMemo{
  if(!uid||typeof localStorage==="undefined")return empty();
  try{const all=JSON.parse(localStorage.getItem(CKEY(uid))||"{}");const m=all&&all[estKey];
    return {dismissed:{...(m?.dismissed||{})},seen:{...(m?.seen||{})}}}catch{return empty()}
}
export function saveCheckMemo(uid:string|null|undefined,estKey:string,m:CheckMemo){
  if(!uid||typeof localStorage==="undefined")return;
  try{const all=JSON.parse(localStorage.getItem(CKEY(uid))||"{}")||{};all[estKey]=m;localStorage.setItem(CKEY(uid),JSON.stringify(all))}catch{/* storage full or blocked: memory only */}
}
/** findings still to show (not dismissed with the same evidence) and the dismissed ones (to bring back) */
export function splitDismissed(fs:Finding[],m:CheckMemo){
  const shown:Finding[]=[],hidden:Finding[]=[];
  for(const f of fs)(m.dismissed[f.id]===findingSig(f)?hidden:shown).push(f);
  return {shown,hidden};
}
/** important findings not yet seen with their current evidence — asked about once before sending */
export const unseenImportant=(fs:Finding[],m:CheckMemo)=>fs.filter(f=>f.level==="important"&&m.seen[f.id]!==findingSig(f));
