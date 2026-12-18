// Smart estimate checks (lib/estimateChecks.ts): thresholds, silence without data, no false alarms,
// copies left out of history, money worked out by recomputing the whole estimate, stable ids, nothing changed.
import assert from "node:assert/strict";
const M=await import("../../lib/estimateChecks.ts");
const {estimateChecks,estimateTotal,applyCheckAction,checkText,CHECK_LABELS}=M;
const {BELOW_USUAL}=await import("../../lib/priceIntel.ts");
const {tierSummary}=await import("../../lib/tiers.ts");
const {computeCalcTotals}=await import("../../lib/calcEngine.ts");
const {rateObservations}=await import("../../lib/priceIntel.ts");
const {syncMatFee,matFeeName}=await import("../../lib/matFee.ts");

let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const line=(o)=>({id:o.id||"l"+Math.random().toString(36).slice(2,8),taskId:o.taskId??"floor_tile_sqft",name:o.name||"Floor tile",category:o.category||"Tile",
  unit:o.unit||"sqft",quantity:o.quantity??100,difficulty:"standard",laborRate:o.laborRate??8.5,materialRate:o.materialRate??0,suppliesPct:0,suppliesFixed:0,
  minPrice:o.minPrice??0,difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:0.85,highMult:1.25,notes:"",
  ...(o.note!==undefined?{note:o.note}:{}),...(o.laborOwn?{laborOwn:true}:{}),...(o.optional?{optional:true}:{}),...(o.tiers?{tiers:o.tiers}:{})});
let seq=0;
const est=(items,o={})=>({id:o.id||"e"+(++seq),updatedAt:o.updatedAt||`2026-1${(seq%2)+0}-${String(10+seq%18).padStart(2,"0")}T12:00:00Z`,total:0,
  client:o.client??"Client "+seq,project:o.project??"Job "+seq,items,locationMultiplier:o.loc??1,notes:"",discountType:o.discountType||"percent",discountValue:o.discount??0,
  ...(o.copyOf?{copyOf:o.copyOf}:{}),...(o.tiers?{tiers:o.tiers}:{})});
const prices=[
  {id:"floor_tile_sqft",name:"Floor tile",aliases:[],unit:"sqft",rate:8},
  {id:"waterproof_sqft",name:"Waterproofing",aliases:[],unit:"sqft",rate:3},
  {id:"demo_each",name:"Demo vanity",aliases:[],unit:"each",rate:150},
  {id:"tile_material",name:"Tile material",aliases:[],unit:"sqft",rate:0},
  {id:"grout_sqft",name:"Grout",aliases:[],unit:"sqft",rate:1},
];
const draft=(items,o={})=>({id:o.id??"cur",client:o.client??"Me",project:o.project??"Now",items,locationMultiplier:o.loc??1,includeFinish:true,
  discountType:o.discountType||"percent",discountValue:o.discount??0,...(o.copyOf?{copyOf:o.copyOf}:{}),...(o.tiers?{tiers:o.tiers}:{})});
const by=(fs,code)=>fs.filter(f=>f.code===code);
const hist=(rates,extra={})=>rates.map(r=>est([line({laborRate:r,quantity:extra.qty??100})],extra));

// ---- 1. rate below usual: threshold, n, period, money by full recompute ----
{
  const saved=hist([8,8.5,9]);const ctx={saved,prices};
  const d=draft([line({id:"a",laborRate:6})]);
  const f=by(estimateChecks(d,ctx),"rate-below-usual")[0];
  ok(f&&f.level==="important"&&f.kind==="fact"&&f.n===3&&f.lineId==="a","below usual flagged with n=3");
  eq(f.action,{type:"set-rate",lineId:"a",rate:8.5},"accept sets the median");
  eq(f.delta,estimateTotal(applyCheckAction(d,f.action))-estimateTotal(d),"delta = whole estimate recomputed");
  eq(f.delta,250,"(8.5−6)×100");
  ok(f.period&&f.period.from<=f.period.to,"period present");
  const edge=8.5*(1-BELOW_USUAL);
  ok(!by(estimateChecks(draft([line({laborRate:edge})]),ctx),"rate-below-usual").length,"exactly at the threshold — silent");
  ok(by(estimateChecks(draft([line({laborRate:edge-0.01})]),ctx),"rate-below-usual").length===1,"just past the threshold — flagged");
  ok(!by(estimateChecks(d,{saved:hist([8.5,9]),prices}),"rate-below-usual").length,"two estimates only — silent");
  ok(!by(estimateChecks(draft([line({laborRate:6,unit:"each"})]),ctx),"rate-below-usual").length,"different unit is a different history");
}
// ---- 2. the open estimate and its copies are left out of history ----
{
  const cur="cur";
  const saved=[est([line({laborRate:6})],{id:cur,client:"Me",project:"Now"}),
    est([line({laborRate:8.5})],{copyOf:cur,client:"Me",project:"Now (copy)"}),
    est([line({laborRate:8.5})],{client:"Me",project:"Now (copy) (copy)"}),
    est([line({laborRate:8.5})]),est([line({laborRate:8.5})])];
  const d=draft([line({laborRate:6})]);
  ok(!by(estimateChecks(d,{saved,prices}),"rate-below-usual").length,"own copies do not make up history (only 2 independent left)");
  const fs=estimateChecks(d,{saved:[...saved,est([line({laborRate:9})])],prices});
  const f=by(fs,"rate-below-usual")[0];
  ok(f&&f.n===3,"one more independent estimate → 3, copies still out");
  const unsaved=draft([line({laborRate:6})],{id:null,client:"Me",project:"Now"});
  ok(!by(estimateChecks(unsaved,{saved,prices}),"rate-below-usual").length,"unsaved draft with the same client+project: its versions are out too");
}
// ---- 3. no price, zero labor, deliberately free, optional, materials-only ----
{
  const ctx={saved:[],prices};
  const d=draft([line({id:"n1",taskId:"demo_each",name:"Demo vanity",unit:"each",quantity:1,laborRate:0})]);
  const f=by(estimateChecks(d,ctx),"no-price")[0];
  ok(f&&f.level==="important"&&f.source==="price-list","catalog line without price");
  eq(f.action,{type:"set-rate",lineId:"n1",rate:150},"accept puts the price-list rate");
  eq(f.delta,150,"delta 150");
  const c=by(estimateChecks(draft([line({id:"c1",taskId:"",name:"Haul away",unit:"each",quantity:1,laborRate:0})]),ctx),"no-price")[0];
  ok(c&&c.delta===null&&c.action.type==="none","custom line: flagged, no invented price");
  ok(!estimateChecks(draft([line({taskId:"demo_each",unit:"each",quantity:1,laborRate:0,laborOwn:true})]),ctx).some(x=>x.code==="no-price"),"rate typed as 0 by hand = free on purpose");
  ok(!estimateChecks(draft([line({taskId:"",unit:"each",quantity:1,laborRate:0,note:"touch-up, no charge"})]),ctx).some(x=>x.code==="no-price"),"note says no charge");
  ok(!estimateChecks(draft([line({taskId:"",unit:"each",quantity:1,laborRate:0,note:"безкоштовно"})]),ctx).some(x=>x.code==="no-price"),"note says безкоштовно");
  ok(!estimateChecks(draft([line({taskId:"demo_each",unit:"each",quantity:1,laborRate:0,optional:true}),line({})]),ctx).some(x=>x.code==="no-price"),"optional line ignored");
  ok(!estimateChecks(draft([line({taskId:"tile_material",laborRate:0,materialRate:4})]),ctx).some(x=>x.code==="zero-labor"||x.code==="no-price"),"materials-only job (price list labor 0) — silent");
  const z=by(estimateChecks(draft([line({id:"z",taskId:"waterproof_sqft",name:"Waterproofing",laborRate:0,materialRate:1.5,quantity:80})]),ctx),"zero-labor")[0];
  ok(z&&z.delta===240,"zero labor with materials: price-list labor 3×80");
  ok(!estimateChecks(draft([line({taskId:"waterproof_sqft",laborRate:0,materialRate:1.5,laborOwn:true})]),ctx).some(x=>x.code==="zero-labor"),"zero typed by hand — silent");
}
// ---- 4. minimum price, unit mismatch, rate below price list, rate above usual ----
{
  const ctx={saved:hist([8,8.5,9]),prices};
  const m=by(estimateChecks(draft([line({id:"m",quantity:10,laborRate:8.5,minPrice:300})]),ctx),"min-price")[0];
  ok(m&&m.v.topUp===215&&m.delta===null,"minimum price: 300 − 85 topped up");
  const u=by(estimateChecks(draft([line({id:"u",taskId:"demo_each",unit:"sqft",laborRate:150,quantity:1})]),ctx),"unit-mismatch")[0];
  ok(u&&u.level==="important","unit differs from price list");
  const pl=by(estimateChecks(draft([line({id:"p",laborRate:7.5,laborOwn:true})]),{saved:[],prices}),"rate-below-price-list")[0];
  ok(pl&&pl.level==="info"&&pl.delta===50,"hand rate below price list: info, +$50");
  const both=estimateChecks(draft([line({id:"p",laborRate:6,laborOwn:true})]),ctx);
  ok(by(both,"rate-below-usual").length===1&&!by(both,"rate-below-price-list").length,"one suggestion per line, not two");
  const hi=by(estimateChecks(draft([line({id:"h",laborRate:11})]),ctx),"rate-above-usual")[0];
  ok(hi&&hi.level==="info"&&hi.action.type==="none"&&hi.delta===-250,"above usual: info, no action, −$250 vs median");
  ok(!by(estimateChecks(draft([line({laborRate:10.6})]),ctx),"rate-above-usual").length,"+24.7% — silent");
}
// ---- 5. duplicates: rooms and notes are different lines ----
{
  const ctx={saved:[],prices};
  const d=draft([line({id:"d1",name:"Install toilet",taskId:"",unit:"each",quantity:1,laborRate:180}),line({id:"d2",name:"Install toilet",taskId:"",unit:"each",quantity:1,laborRate:180})]);
  const f=by(estimateChecks(d,ctx),"duplicate-line");
  ok(f.length===1&&f[0].lineId==="d2"&&f[0].kind==="assumption"&&f[0].level==="info","second line flagged");
  eq(f[0].delta,-180,"removing it: −180");
  ok(!by(estimateChecks(draft([line({id:"r1",note:"Master bath"}),line({id:"r2",note:"Bonus bath"})]),ctx),"duplicate-line").length,"different rooms (notes) — silent");
  ok(!by(estimateChecks(draft([line({id:"r1",name:"Floor tile – master"}),line({id:"r2",name:"Floor tile – bonus"})]),ctx),"duplicate-line").length,"different names — silent");
  ok(!by(estimateChecks(draft([line({id:"t1",tiers:[0]}),line({id:"t2",tiers:[1,2]})]),ctx),"duplicate-line").length,"Good/Better/Best alternatives — silent");
}
// ---- 6. unusual quantity: compared per job total, rooms summed ----
{
  const saved=[80,90,100].map(q=>est([line({quantity:q})]));const ctx={saved,prices};
  const f=by(estimateChecks(draft([line({id:"q",quantity:850})]),ctx),"qty-unusual")[0];
  ok(f&&f.v.usual===90&&f.lineId==="q"&&f.delta===null,"850 vs usual 90 flagged, no money guessed");
  ok(!by(estimateChecks(draft([line({quantity:250})]),ctx),"qty-unusual").length,"2.8× — silent");
  ok(by(estimateChecks(draft([line({quantity:30})]),ctx),"qty-unusual").length===1,"3× smaller — flagged");
  const rooms=estimateChecks(draft([line({id:"a",quantity:45,note:"Master"}),line({id:"b",quantity:50,note:"Bonus"})]),ctx);
  ok(!by(rooms,"qty-unusual").length,"job split by rooms: 45+50 compared whole — silent");
  ok(!by(estimateChecks(draft([line({quantity:850,unit:"each"})]),ctx),"qty-unusual").length,"different unit — no comparison");
}
// ---- 7. a job that was in most SIMILAR estimates, missing here ----
{
  const acc=(q=1)=>line({taskId:"demo_each",name:"Accessories",unit:"each",quantity:q,laborRate:135});
  const wp=(q)=>line({taskId:"waterproof_sqft",name:"Waterproofing",quantity:q,laborRate:3.5});
  const mk=(q,extra=[])=>est([line({quantity:q}),acc(),...extra]);
  const ctx={saved:[mk(80),mk(90),mk(100)],prices};
  const d=draft([line({id:"x",quantity:60})]);
  const f=by(estimateChecks(d,ctx),"companion-missing")[0];
  ok(f&&f.kind==="assumption"&&f.level==="check"&&f.n===3&&f.v.co===3,"3 of 3 similar estimates had it");
  ok(f.action.type==="add-line"&&f.action.item.quantity===1&&f.action.item.laborRate===135&&f.action.item.laborOwn,"same quantity every time → line with that quantity and the usual rate");
  eq(f.delta,135,"by full recompute");
  ok(f.id==="companion-missing:demo_each","stable id");
  const area=by(estimateChecks(d,{saved:[mk(80,[wp(70)]),mk(90,[wp(90)]),mk(100,[wp(95)])],prices}),"companion-missing").find(x=>x.v.name==="Waterproofing");
  ok(area&&area.action.type==="none"&&area.delta===null&&area.v.qty===0,"quantity varied → nothing invented");
  ok(!by(estimateChecks(d,{saved:[mk(80),mk(90),est([line({quantity:70})])],prices}),"companion-missing").length,"2 of 3 (67%) — silent");
  ok(!by(estimateChecks(draft([line({quantity:60}),line({taskId:"demo_each",unit:"each",quantity:1,optional:true})]),ctx),"companion-missing").length,"already there (even optional) — silent");
  ok(!by(estimateChecks(d,{saved:[mk(80),mk(90)],prices}),"companion-missing").length,"fewer than 3 similar — silent");
  // a small repair is not compared with full remodels
  const big=(i)=>est(["a","b","c","d","e","f","g","h"].map(t=>line({taskId:"job_"+t,name:t,unit:"each",quantity:1,laborRate:100})).concat([line({quantity:80+i})]));
  ok(!by(estimateChecks(d,{saved:[big(1),big(2),big(3)],prices}),"companion-missing").length,"1 job in common of 9 (11%) — not similar, silent");
}
// ---- 8. discount above usual ----
{
  const saved=[5,5,6].map(p=>est([line({})],{discount:p}));const ctx={saved,prices};
  const d=draft([line({})],{discount:10});
  const f=by(estimateChecks(d,ctx),"discount-above-usual")[0];
  ok(f&&f.v.now===10&&f.v.usual===5,"10% vs usual 5%");
  eq(f.action,{type:"set-discount",discountType:"percent",value:5},"accept: 5%");
  eq(f.delta,42.5,"labor 850: discount 85 → 42.5");
  ok(!by(estimateChecks(draft([line({})],{discount:6}),ctx),"discount-above-usual").length,"6% (+20%) — silent");
  const a=by(estimateChecks(draft([line({})],{discountType:"amount",discount:100}),ctx),"discount-above-usual")[0];
  ok(a&&a.action.discountType==="amount"&&a.action.value===42.5,"amount discount suggested as amount");
  ok(!by(estimateChecks(d,{saved:saved.slice(0,2),prices}),"discount-above-usual").length,"fewer than 3 discounted estimates — silent");
}
// ---- 9. potential total: one recompute, no double counting, with minimums, region and discount ----
{
  const saved=hist([8,8.5,9]);
  const its=[line({id:"a",laborRate:6,quantity:20,minPrice:200}),line({id:"b",taskId:"demo_each",name:"Demo",unit:"each",quantity:1,laborRate:0}),line({id:"c",laborRate:6,laborOwn:true,quantity:50,note:"Bonus"})];
  const d=draft(its,{loc:1.1,discount:10});
  const fs=estimateChecks(d,{saved,prices});
  const p=by(fs,"potential-total")[0];
  ok(p&&p.kind==="forecast"&&p.v.count===3,"three fact-based raises");
  let next=d;for(const id of ["a","c"])next=applyCheckAction(next,{type:"set-rate",lineId:id,rate:8.5});next=applyCheckAction(next,{type:"set-rate",lineId:"b",rate:150});
  eq(p.delta,Math.round((estimateTotal(next)-estimateTotal(d))*100)/100,"equals one full recompute");
  const a=fs.find(f=>f.id==="rate-below-usual:a");
  ok(a&&a.delta===null,"line a: the minimum price already covers the usual rate — no money claimed");
  const sumSingles=fs.filter(f=>["rate-below-usual","no-price"].includes(f.code)).reduce((s,f)=>s+(f.delta||0),0);
  ok(Math.abs(p.delta-sumSingles)<0.011,"the total counts each line once (equals the separate amounts here)");
  // amount discount larger than labor: adding up separate amounts would be wrong; one recompute is right
  const cap=draft([line({id:"a",laborRate:6,quantity:10}),line({id:"b",laborRate:6,quantity:10,note:"2"})],{discountType:"amount",discount:130});
  const cf=estimateChecks(cap,{saved,prices});const cp=by(cf,"potential-total")[0];
  let cn=cap;for(const id of ["a","b"])cn=applyCheckAction(cn,{type:"set-rate",lineId:id,rate:8.5});
  eq(cp.delta,Math.round((estimateTotal(cn)-estimateTotal(cap))*100)/100,"capped discount: one recompute");
  eq([cp.delta,by(cf,"rate-below-usual").reduce((s,f)=>s+f.delta,0)],[40,30],"capped discount: separate amounts (30) would be wrong, one recompute gives 40");
  ok(!by(fs,"rate-below-price-list").length,"line c counted once");
  ok(!by(estimateChecks(draft([line({id:"a",laborRate:6})]),{saved,prices}),"potential-total").length,"one finding only — no separate total");
}
// ---- 10. totals match the estimate screen ----
{
  const its=[line({quantity:20,minPrice:200}),line({materialRate:2,laborRate:5}),line({optional:true,laborRate:99})];
  for(const [type,v] of [["percent",10],["amount",50],["amount",99999]]){
    const d=draft(its,{loc:1.15,discountType:type,discount:v});
    const t=computeCalcTotals(its,1.15,true);const raw=type==="percent"?t.labor*v/100:v;
    eq(estimateTotal(d),Math.round(Math.max(0,t.lineTotal-Math.min(Math.round(raw*100)/100,t.labor))*100)/100,`same as screen (${type} ${v})`);
  }
  const tiers={enabled:true,names:["G","B","Be"],mult:[1,1.4,2],chosen:2};
  const td=draft([line({materialRate:3}),line({id:"w",tiers:[2],laborRate:4})],{tiers});
  eq(estimateTotal(td),tierSummary(td.items,tiers,2,{loc:1,includeFinish:true,discountType:"percent",discountValue:0}).total,"tiers: chosen variant total");
}
// ---- 11. stable ids, nothing changed, texts in both languages ----
{
  const saved=[80,90,100].map(q=>est([line({quantity:q,laborRate:8.5}),line({taskId:"waterproof_sqft",quantity:q,laborRate:3.5})],{discount:5}));
  saved.push(est([line({})],{discount:5}));
  const items=[line({id:"a",laborRate:6,quantity:900}),line({id:"b",taskId:"demo_each",unit:"each",quantity:1,laborRate:0}),line({id:"c",taskId:"",name:"X",unit:"each",quantity:1,laborRate:0}),
    line({id:"d",taskId:"",name:"X",unit:"each",quantity:1,laborRate:0}),line({id:"e",laborRate:11,quantity:10,minPrice:500,note:"porch"})];
  const d=draft(items,{discount:12});
  const before=JSON.stringify({saved,d,prices});
  const fs=estimateChecks(d,{saved,prices});
  eq(JSON.stringify({saved,d,prices}),before,"inputs not changed");
  const rev=estimateChecks({...d,items:[...items].reverse()},{saved,prices});
  eq(new Set(rev.map(f=>f.id)).size,rev.length,"ids unique");
  const ids=fs.map(f=>f.id).filter(i=>!i.startsWith("duplicate-line"));
  ok(ids.every(i=>rev.some(f=>f.id===i)),"ids stable when lines are reordered");
  const codes=new Set(fs.map(f=>f.code));
  for(const c of ["rate-below-usual","no-price","qty-unusual","companion-missing","discount-above-usual","duplicate-line","min-price","potential-total"])ok(codes.has(c),"covers "+c);
  for(const f of fs)for(const en of [false,true]){
    const t=checkText(f,en);
    ok(t.title&&t.detail&&t.formula&&!/undefined|NaN|\[object/.test(t.title+t.detail+t.formula),`${f.code} text ${en?"en":"uk"}`);
    if(en)ok(!/[а-яіїєґ]/i.test(t.title+t.detail+t.formula)||/[“«]/.test(t.detail),`${f.code}: English text has no Ukrainian`);
  }
  ok(fs.every(f=>f.code!=="potential-total"||f.kind==="forecast"),"forecast is never labelled fact");
  eq(Object.keys(CHECK_LABELS.uk).sort(),Object.keys(CHECK_LABELS.en).sort(),"labels uk/en parity");
  ok(estimateChecks(draft([]),{saved,prices}).length===0,"empty estimate — nothing");
}
// ---- 12. Codex round 1: Good / Better / Best alternatives, unscaled companion line, material purchasing fee ----
{
  const tiers={enabled:true,names:["G","B","Be"],mult:[1,1.4,2]};
  const saved=[1,1,1].map(()=>est([line({taskId:"demo_each",unit:"each",quantity:1,laborRate:150})]));
  const alts=[0,1,2].map(i=>line({id:"t"+i,taskId:"demo_each",name:"Vanity "+i,unit:"each",quantity:1,laborRate:150,tiers:[i]}));
  ok(!by(estimateChecks(draft(alts,{tiers}),{saved,prices}),"qty-unusual").length,"alternatives with no choice are not added up");
  ok(!by(estimateChecks(draft(alts,{tiers:{...tiers,chosen:1}}),{saved,prices}),"qty-unusual").length,"chosen variant: quantity 1, as usual");
  ok(by(estimateChecks(draft(alts.map(l=>({...l,tiers:undefined}))),{saved,prices}),"qty-unusual").length===1,"same three lines without variants do add up");
  // companion copied from a saved Best estimate keeps its own (unscaled) material rate
  const best={...tiers,chosen:2};
  const mk=(q)=>est([line({quantity:q}),line({taskId:"demo_each",name:"Accessories",unit:"each",quantity:1,laborRate:135,materialRate:20})],{tiers:best});
  const d=draft([line({id:"x",quantity:60})],{tiers:best});
  const f=by(estimateChecks(d,{saved:[mk(80),mk(90),mk(100)],prices}),"companion-missing")[0];
  ok(f&&f.action.type==="add-line"&&f.action.item.materialRate===20,"material rate unscaled (20, not 40)");
  eq(f.delta,135+40,"Best ×2 applied once: 135 + 20×2");
  // generated material purchasing fee is not a labor rate
  const feeLine=(rate)=>({...line({taskId:"mat_fee",name:matFeeName(15),unit:"each",quantity:1,laborRate:rate}),category:"Materials"});
  const fees=[1,2,3].map(()=>est([line({materialRate:10}),feeLine(150)]));
  ok(!rateObservations(fees).some(o=>o.taskId==="mat_fee"),"price history ignores the fee line");
  const cur=draft([line({id:"m",materialRate:1}),feeLine(15)]);
  const fs=estimateChecks(cur,{saved:fees,prices});
  ok(!fs.some(x=>x.lineId&&cur.items.find(l=>l.id===x.lineId)?.taskId==="mat_fee"),"no finding on the fee line");
  ok(!by(fs,"potential-total").length,"fee not in the potential total");
  // accepting a change keeps the fee in step with materials, as the screen does
  const its=syncMatFee([line({id:"m",materialRate:2,laborRate:5})],15,1,true);
  const withFee=draft(its);
  const add=line({id:"new",taskId:"",name:"Extra",unit:"each",quantity:1,laborRate:0,materialRate:100});
  const after=applyCheckAction(withFee,{type:"add-line",item:add});
  const fee=after.items.find(l=>l.taskId==="mat_fee");
  ok(fee&&fee.laborRate===Math.round((200+100)*0.15*100)/100,"fee follows materials after accepting (300 × 15%)");
}
// ---- 13. Codex round 2: free words, variant money, materials share with variants, fee % without a fee line ----
{
  const ctx={saved:[],prices};
  for(const note of ["Materials not included","lead-free","free-standing tub"])
    ok(estimateChecks(draft([line({taskId:"",name:"Tub",unit:"each",quantity:1,laborRate:0,note})]),ctx).some(x=>x.code==="no-price"),`"${note}" is not a free price`);
  const best={enabled:true,names:["G","B","Be"],mult:[1,1.4,2],chosen:2};
  const m=line({id:"m",taskId:"",name:"Vanity",unit:"each",quantity:1,laborRate:100,materialRate:100,minPrice:250});
  ok(!by(estimateChecks(draft([m],{tiers:best}),ctx),"min-price").length,"Best: 100 + 200 = 300 ≥ 250 — no minimum top-up");
  ok(by(estimateChecks(draft([m]),ctx),"min-price").length===1,"no variants: 200 < 250 — topped up");
  // materials share: history normalized to its chosen variant
  const good={enabled:true,names:["G","B","Be"],mult:[1,1.4,2],chosen:0};
  const its=()=>[line({taskId:"",name:"A",unit:"each",quantity:1,laborRate:100,materialRate:100}),line({taskId:"",name:"B",unit:"each",quantity:1,laborRate:100,materialRate:100}),
    line({taskId:"",name:"Lux",unit:"each",quantity:1,laborRate:0,materialRate:10000,tiers:[2]})];
  const hist3=[1,2,3].map(()=>est(its(),{tiers:good,project:"Bathroom"}));
  ok(!by(estimateChecks(draft(its(),{tiers:good,project:"Bathroom"}),{saved:hist3,prices}),"materials-share").length,"same chosen variant as history — no materials warning");
  // fee % set on the screen, no fee line yet (no materials): accepting a line with materials adds the fee
  const noMat=draft([line({id:"a",taskId:"",name:"Labor only",unit:"each",quantity:1,laborRate:300})]);noMat.matFeePct=15;
  const item=line({id:"c",taskId:"",name:"With materials",unit:"each",quantity:1,laborRate:100,materialRate:100});
  const after=applyCheckAction(noMat,{type:"add-line",item});
  ok(after.items.some(l=>l.taskId==="mat_fee"&&l.laborRate===15),"fee line created at 15%");
  eq(estimateTotal(after)-estimateTotal(noMat),215,"delta includes the fee: 100 + 100 + 15");
  const off={...noMat,matFeePct:0};
  eq(estimateTotal(applyCheckAction(off,{type:"add-line",item}))-estimateTotal(off),200,"fee off: 200");
}
// ---- 14. Codex round 3: a companion's rate needs the same evidence as the rate checks ----
{
  const acc=(rate,min)=>line({taskId:"demo_each",name:"Accessories",unit:"each",quantity:1,laborRate:rate,minPrice:min});
  const saved=[est([line({quantity:80}),acc(50,250)]),est([line({quantity:90}),acc(50,250)]),est([line({quantity:100}),acc(250,0)])];
  const f=by(estimateChecks(draft([line({id:"x",quantity:60})]),{saved,prices}),"companion-missing")[0];
  ok(f&&f.v.co===3,"still flagged: it was in 3 of 3 similar estimates");
  ok(f.action.type==="none"&&f.delta===null&&f.v.usual===0,"two minimum-priced, one rated — no usual rate, no priced line");
}
// ---- 15. owner's questions: quantities set by a minimum are not compared; info never in the potential total; labor + materials shown ----
{
  const g=(q)=>line({taskId:"grout_sqft",name:"Grout",quantity:q,laborRate:4,minPrice:123});
  const saved=[1,1,1].map(q=>est([g(q)]));
  ok(!by(estimateChecks(draft([g(12)]),{saved,prices}),"qty-unusual").length,"history «1 sq ft» priced by its minimum — not comparable, silent");
  const real=[40,50,60].map(q=>est([g(q)]));
  ok(by(estimateChecks(draft([g(400)]),{saved:real,prices}),"qty-unusual").length===1,"history priced by quantity — compared");
  // info findings never add to the potential total
  const h=hist([8,8.5,9]);
  const its=[line({id:"low",laborRate:6}),line({id:"np",taskId:"demo_each",name:"Demo",unit:"each",quantity:1,laborRate:0}),
    line({id:"hi",laborRate:11,note:"2"}),line({id:"pl",taskId:"grout_sqft",name:"Grout",quantity:10,laborRate:0.5,laborOwn:true}),line({id:"mn",quantity:5,laborRate:8.5,minPrice:500,note:"3"})];
  const d=draft(its);const fs=estimateChecks(d,{saved:h,prices});
  ok(["rate-above-usual","rate-below-price-list","min-price"].every(c=>by(fs,c).length),"info findings present");
  const p=by(fs,"potential-total")[0];
  let next=applyCheckAction(d,{type:"set-rate",lineId:"low",rate:8.5});next=applyCheckAction(next,{type:"set-rate",lineId:"np",rate:150});
  eq(p.delta,Math.round((estimateTotal(next)-estimateTotal(d))*100)/100,"potential = only the two fact-based raises (250 + 150)");
  eq(p.delta,400,"400, info findings left out");
  // companion text shows labor and materials and the amount
  const acc=line({taskId:"demo_each",name:"Niche",unit:"each",quantity:1,laborRate:625,materialRate:90});
  const c=by(estimateChecks(draft([line({id:"x",quantity:60})]),{saved:[80,90,100].map(q=>est([line({quantity:q}),{...acc}])),prices}),"companion-missing")[0];
  eq(c.delta,715,"625 labor + 90 materials");
  ok(/625/.test(checkText(c,false).detail)&&/90/.test(checkText(c,false).detail)&&/715/.test(checkText(c,false).detail),"text: labor, materials, total");
}
// ---- 16. Codex round 4: a job split into several lines is not copied as one ----
{
  const part=()=>({...line({taskId:"demo_each",name:"Acc",unit:"each",quantity:1,laborRate:100}),suppliesFixed:50});
  const saved=[80,90,100].map(q=>est([line({quantity:q}),part(),part()]));
  const f=by(estimateChecks(draft([line({id:"x",quantity:60})]),{saved,prices}),"companion-missing")[0];
  ok(f&&f.action.type==="none"&&f.delta===null,"two lines each time — flagged, no priced line");
}
console.log(`estimate checks: ${n} checks passed`);
