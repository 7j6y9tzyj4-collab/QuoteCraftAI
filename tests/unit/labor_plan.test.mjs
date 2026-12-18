// PR C: planned crew hours, the owner's targets, forecasts, finished-project median, plan vs fact.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const L=await import("../../lib/laborPlan.ts");
const E=await import("../../lib/estimateChecks.ts");
const C=await import("../../components/LaborPlan.tsx");
const {buildQuoteSnapshot}=await import("../../lib/sharedQuote.ts");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const P=L.DEFAULT_LABOR;

// owner's parameters
eq(P,{dayHours:10,crew:2,targetPersonHour:47.5,helperRate:35,ownerTargetHour:60},"defaults as approved");
eq(L.cleanLabor({dayHours:"8",crew:3,targetPersonHour:-1,helperRate:40,ownerTargetHour:70}),{dayHours:8,crew:3,targetPersonHour:47.5,helperRate:40,ownerTargetHour:70},"settings cleaned; bad value → default");
// people × days × hours a day
const plan=L.makeHoursPlan(2,10,10,"2026-12-01T00:00:00Z");
eq(plan,{workers:2,days:10,hoursPerDay:10,manHours:200,at:"2026-12-01T00:00:00Z"},"2 × 10 × 10 = 200 man-hours");
eq(L.makeHoursPlan(0,5,10),null,"no people → no plan");eq(L.makeHoursPlan(2,"",10),null,"no days → no plan");
// forecast at exactly the targets: $9,500 for 200 man-hours
{
  const f=L.planForecast(9500,plan,P);
  eq([f.revenuePerManHour,f.helperHours,f.helperCost,f.ownerHours,f.ownerEarnings,f.ownerPerHour,f.ownerPerDay],[47.5,100,3500,100,6000,60,600],"$47.50/man-hour, helper 100 h × $35, mine $6,000 = $60/h = $600/day");
  eq([f.fitManHours,f.fitDays],[200,10],"the price holds 200 man-hours = 10 days for two");
  const solo=L.planForecast(3000,L.makeHoursPlan(1,5,10),P);
  eq([solo.helperCost,solo.ownerPerHour],[0,60],"alone: no helper cost");
}
// estimate checks from the plan (forecasts; nothing without a plan)
const item=(o)=>({id:o.id||"l1",taskId:"",name:"Work",category:"x",unit:"each",quantity:1,difficulty:"standard",laborRate:o.r,materialRate:0,suppliesPct:0,suppliesFixed:0,minPrice:0,
  difficultyMultipliers:{basic:1,standard:1,difficult:1},lowMult:0.85,highMult:1.25,notes:""});
const draft=(r,extra={})=>({id:"e",client:"c",project:"p",items:[item({r})],locationMultiplier:1,includeFinish:true,discountType:"percent",discountValue:0,...extra});
const fin=(median,nn=4)=>({median,n:nn,from:"2026-09-01",to:"2026-12-01"});
{
  const none=E.laborPlanChecks(draft(9500),{prefs:P,finished:fin(57)});
  eq(none.map(f=>[f.code,f.kind,f.level]),[["no-hours-plan","no-data","info"]],"no plan → 'not enough data' only, no figures");
  ok(!E.laborPlanChecks(draft(9500,{hoursPlan:plan}),{prefs:P,finished:fin(47.5)}).length,"at the targets and the median → silent");
  const low=E.laborPlanChecks(draft(8000,{hoursPlan:plan}),{prefs:P,finished:fin(57)});
  const codes=low.map(f=>f.code).sort();
  eq(codes,["owner-below-target","plan-below-target","plan-below-usual"],"$8,000 / 200 h = $40: below median 57 (−15%), below target, owner $45/h");
  const t=low.find(f=>f.code==="plan-below-target");eq(t.delta,1500,"to reach $47.50 × 200 = $9,500: +$1,500");ok(t.kind==="forecast","forecast, not fact");
  const u=low.find(f=>f.code==="plan-below-usual");eq([u.delta,u.n],[3400,4],"to reach the median 57 × 200: +$3,400, 4 projects");
  const o=low.find(f=>f.code==="owner-below-target");eq([o.v.perHour,o.v.perDay,o.v.earn],[45,450,4500],"mine 4,500 → $45/h, $450/day");
  ok(!E.laborPlanChecks(draft(8000,{hoursPlan:plan}),{prefs:P,finished:fin(null,2)}).some(f=>f.code==="plan-below-usual"),"fewer than 3 finished → no median check");
  const disc=E.laborPlanChecks(draft(10000,{hoursPlan:plan,discountValue:10}),{prefs:P,finished:fin(null)});
  ok(disc.some(f=>f.code==="plan-below-target"&&f.v.labor===9000),"labor after the discount (10% → $9,000)");
  for(const f of low)for(const en of [false,true]){const x=E.checkText(f,en);ok(x.title&&x.detail&&!/undefined|NaN/.test(x.title+x.detail+x.formula),`${f.code} text ${en?"en":"uk"}`)}
  ok(!E.estimateChecks(draft(8000,{hoursPlan:plan}),{saved:[],prices:[]}).some(f=>f.code==="potential-total"),"plan forecasts never enter the potential total");
}
// finished-project median: labor after discounts ÷ logged hours, done only, ≥ 8 h, ≥ 3 projects
const proj=(id,labor,hours,done=true,extra={})=>({id,client:"C"+id,project:"P",notes:"",updatedAt:"",...(done?{status:"done"}:{}),labor:[{id:"l",description:"w",amount:labor}],receipts:[],payments:done?[{id:"p",date:"",amount:labor,method:"Zelle"}]:[],
  workLog:[{id:"w",date:"12/0"+(Number(id)%9+1)+"/2026",workerId:"me",hours}],crew:[{id:"me",name:"Я",rate:50,self:true}],...extra});
{
  const r=L.finishedRates([proj("1",3100,51),proj("2",14070,292),proj("3",6450,120),proj("4",850,13),proj("5",5000,4),proj("6",9000,100,false)]);
  eq(r.rates.length,4,"done projects with ≥ 8 h only");
  eq(r.median,57.27,"median of 60.78, 48.18, 53.75, 65.38");
  eq(L.finishedRates([proj("1",3100,51),proj("2",14070,292)]).median,null,"fewer than 3 → no median");
  const d=L.finishedRates([proj("1",3100,51,true,{discounts:[{id:"d",date:"",amount:100,kind:"amount"}],payments:[{id:"p",date:"",amount:3000,method:"Zelle"}]}),proj("2",1,1),proj("3",1,1)]);
  eq(d.rates[0].rate,58.82,"discount taken off: 3,000 ÷ 51");
}
// plan vs fact
{
  const est=L.makeHoursPlan(2,5,10,"2026-12-01T00:00:00Z");
  const s=(hrs,extra={})=>({...proj("9",5000,0,false),workLog:hrs.map((h,i)=>({id:"w"+i,date:"12/0"+(i+2)+"/2026",workerId:"me",hours:h})),...extra});
  eq(L.planVsFact(s([10]),null,P),null,"no plan anywhere → nothing");
  const a=L.planVsFact(s([20,20,20]),est,P);eq([a.plan,a.source,a.used,a.pct,a.level,a.beforeWork],[100,"estimate",60,60,"ok",true],"estimate plan, 60%");
  eq(L.planVsFact(s([40,40]),est,P).level,"warn","80% → warn");eq(L.planVsFact(s([50,50]),est,P).level,"full","100% → used up");
  eq(L.planVsFact(s([60,60]),est,P).level,"over","120% → over");
  const own=L.planVsFact(s([10],{hoursPlan:50,hoursPlanAt:"2026-12-05T10:00:00Z"}),est,P);eq([own.source,own.plan,own.beforeWork],["project",50,false],"project plan set after work began → flagged");
  eq(L.planVsFact(s([10],{hoursPlan:50}),null,P).beforeWork,null,"old project plan without a date → unknown");
  ok(a.finished===false&&a.actualOwnerPerHour===null,"unfinished: no final $/h presented as fact");
  const paidOnly=L.planVsFact({...s([50,50]),payments:[{id:"p",date:"",amount:5000,method:"Zelle"}]},est,P);
  ok(!paidOnly.finished&&paidOnly.actualOwnerPerHour===null,"paid in full but not marked finished → no final figures");
  const done=L.planVsFact({...s([50,50]),status:"done",payments:[{id:"p",date:"",amount:5000,method:"Zelle"}]},est,P);
  ok(done.finished&&done.actualRevenuePerManHour===50,"finished: actual 5,000 ÷ 100 h");
}
// screen: both languages, owner-only, plan box empty until typed
{
  for(const en of [false,true]){
    const h=renderToStaticMarkup(React.createElement(C.LaborPlanBox,{plan:plan,prefs:P,labor:9500,median:57,en,onChange(){}}));
    ok(/qmLP noPrint/.test(h)&&h.includes("data-notr"),"owner-only box");
    ok(h.includes("$6,000")&&h.includes("$60")&&h.includes("$600")&&h.includes("$3,500"),"mine per project / hour / day and helpers' pay");
    ok(h.includes(en?"Only you see this":"клієнт цього не бачить"),"says the client does not see it");
    const s=renderToStaticMarkup(React.createElement(C.LaborPrefsEditor,{prefs:P,en,onChange(){}}));
    ok(s.includes("$95")&&s.includes("$600"),"settings show crew $95/h and owner day $600");
  }
  const empty=renderToStaticMarkup(React.createElement(C.LaborPlanBox,{plan:undefined,prefs:P,labor:9500,median:null,en:false,onChange(){}}));
  ok(empty.includes("Додати план годин")&&!empty.includes("$6,000"),"no plan → no numbers, just the button");
  const k=o=>Object.keys(o).sort();eq(k(C.LP_TEXT.uk),k(C.LP_TEXT.en),"texts uk/en parity");
}
// nothing of it reaches the client
{
  const snap=buildQuoteSnapshot({client:"C",project:"P",items:[item({r:100})],locationMultiplier:1,includeFinish:true,totals:{labor:100,materials:0,supplies:0,finish:0,lineTotal:100,low:85,high:125},discount:0,discountLabel:"",grandTotal:100,notes:""});
  ok(!/hoursPlan|manHours|helper|owner/i.test(JSON.stringify(snap)),"client snapshot has no plan, pay or earnings");
}
// Codex round 1
{
  const solo=L.makeHoursPlan(1,10,10);
  const fs=E.laborPlanChecks(draft(5000,{hoursPlan:solo}),{prefs:P,finished:fin(null)});
  eq(fs.map(f=>f.code),["owner-below-target"],"solo: $5,000 / 100 h = $50 < $60 → owner check, revenue target met");
  const h=renderToStaticMarkup(React.createElement(C.LaborPlanBox,{plan:solo,prefs:P,labor:9500,median:null,en:true,onChange(){}}));
  ok(h.includes("~20 days"),"days the price holds use the typed crew (1 person × 10 h → 20 days)");
}
// Codex round 2: one effective plan everywhere
{
  const S=await import("../../lib/statement.ts");
  const st={...proj("9",9500,0,false),workLog:[{id:"w",date:"12/02/2026",workerId:"me",hours:80}]};
  const b=S.hoursBudget(st,100);const pv=L.planVsFact(st,L.makeHoursPlan(2,5,10),P);
  eq([b.plan,b.pct,b.level,b.fromEstimate],[100,80,"warn",true],"budget uses the estimate plan: 80% → warn");
  eq([pv.plan,pv.pct,pv.level],[100,80,"warn"],"plan vs fact agrees");
  eq(S.hoursBudget(st).plan,200,"no estimate plan → as before (from price at $47.50)");
  eq(S.hoursBudget({...st,hoursPlan:150},100).plan,150,"project's own budget wins");
}
// Codex round 3: plan time and work dates on the same (Chicago) calendar
{
  eq(L.localDay("2026-12-18T01:00:00Z"),"2026-12-17","7 p.m. CST Dec 17 is Dec 17");
  const st={...proj("9",5000,0,false),hoursPlan:100,hoursPlanAt:"2026-12-18T01:00:00Z",workLog:[{id:"w",date:"12/18/2026",workerId:"me",hours:8}]};
  eq(L.planVsFact(st,null,P).beforeWork,true,"plan set the evening before the first work day → before work");
}
// Owner's scenarios (facts from the work log; each worker at his own rate and his own hours)
{
  const S=await import("../../lib/statement.ts");
  const base=(log,crew,extra={})=>({id:"x",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:9500}],receipts:[],
    payments:[{id:"p",date:"",amount:9500,method:"Zelle"}],status:"done",crew,workLog:log,...extra});
  const me={id:"me",name:"Я",rate:50,self:true},andriy={id:"a",name:"Андрій",rate:35},third={id:"t",name:"Третій",rate:25};
  const days=(id,h,n)=>Array.from({length:n},(_,i)=>({id:id+i,date:`12/${String(i+1).padStart(2,"0")}/2026`,workerId:id,hours:h}));
  const est=L.makeHoursPlan(2,10,10,"2026-11-30T12:00:00Z");
  // 1. alone
  const solo=L.planVsFact(base(days("me",10,10),[me]),est,P);
  eq([solo.used,solo.actualRevenuePerManHour,solo.actualOwnerPerHour],[100,95,95],"alone: 9,500 ÷ 100 h; no helper cost");
  // 2. me 10 h, Andriy 8 h a day
  const uneq=L.planVsFact(base([...days("me",10,10),...days("a",8,10)],[me,andriy]),est,P);
  eq([uneq.used,uneq.actualRevenuePerManHour,uneq.actualOwnerPerHour],[180,52.78,67],"me 100 h + Andriy 80 h: helper 80 × $35 = $2,800; mine (9,500 − 2,800) ÷ 100 = $67");
  // 3. Andriy alone
  const helperOnly=L.planVsFact(base(days("a",10,10),[me,andriy]),est,P);
  eq([helperOnly.actualRevenuePerManHour,helperOnly.actualOwnerPerHour],[95,null],"Andriy alone: no own hours → no 'per my hour' figure");
  // 4. three people, different rates
  const three=L.planVsFact(base([...days("me",10,10),...days("a",10,10),...days("t",10,10)],[me,andriy,third]),est,P);
  eq([three.used,three.actualOwnerPerHour],[300,35],"3 × 100 h: helpers 100 × 35 + 100 × 25 = 6,000; mine 3,500 ÷ 100 = $35");
  // 5. discount
  const disc=L.planVsFact(base([...days("me",10,10),...days("a",10,10)],[me,andriy],{discounts:[{id:"d",date:"",amount:500,kind:"amount"}],payments:[{id:"p",date:"",amount:9000,method:"Zelle"}]}),est,P);
  eq([disc.actualRevenuePerManHour,disc.actualOwnerPerHour,disc.forecast.ownerEarnings],[45,55,5500],"$500 discount: 9,000 ÷ 200; mine (9,000 − 3,500) ÷ 100 = $55");
}
// only projects marked finished by hand count in the statistics
{
  const paid={...proj("7",9000,100,false),payments:[{id:"p",date:"",amount:9000,method:"Zelle"}]};
  eq(L.finishedRates([proj("1",3100,51),proj("2",14070,292),proj("3",6450,120),paid]).rates.length,3,"paid in full but not marked finished → left out");
}
console.log(`labor plan: ${n} checks passed`);
