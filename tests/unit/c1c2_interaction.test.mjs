// C1 × C2: dated helper rates together with per-person plans.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
process.env.NEXT_PUBLIC_SUPABASE_URL||="http://127.0.0.1:9";process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||="test";
const S=await import("../../lib/statement.ts");
const L=await import("../../lib/laborPlan.ts");
const {applyRows}=await import("../../lib/inboxApply.ts");
const {buildQuoteSnapshot}=await import("../../lib/sharedQuote.ts");
const {default:InvoiceView}=await import("../../app/q/[token]/InvoiceView.tsx");
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const P=L.DEFAULT_LABOR;
const me={id:"pm",name:"Я",rate:0,self:true,teamId:"me"},andriy={id:"pa",name:"Андрій",rate:35,teamId:"andriy"};
const days=(wid,m,from,cnt,h)=>Array.from({length:cnt},(_,i)=>({id:`${wid}${m}${i}`,date:`${m}/${String(from+i).padStart(2,"0")}/2026`,workerId:wid,hours:h}));
const proj=(log,crew=[me,andriy],extra={})=>({id:"s",client:"Client",project:"Job",notes:"",updatedAt:"",labor:[{id:"l",description:"Tile",amount:9500}],receipts:[],
  payments:[{id:"p",date:"12/20/2026",amount:9500,method:"Zelle"}],crew,workLog:log,...extra});
const plan=L.makeCrewPlan([{id:"me",name:"Я",self:true,rate:0,days:10,hoursPerDay:10},{id:"andriy",name:"Андрій",self:false,rate:35,days:10,hoursPerDay:8}],"2026-11-25T12:00:00Z");
const planCopy=JSON.parse(JSON.stringify(plan));
const log=[...days("pm",12,1,10,10),...days("pa",12,1,10,8)];

// 1. a raise for Andriy from Dec 6 leaves Dec 1–5 at $35
const ch=S.rateChange(proj(log),"pa",40,"2026-12-06");
const after=proj(log,[me,ch.member]);
const row=S.crewSummary(after).rows.find(r=>r.id==="pa");
eq(row.accrued,5*8*35+5*8*40,"Dec 1–5 × $35 + Dec 6–10 × $40 = $3,000");
eq(ch.rows.map(r=>r.date),["2026-12-06","2026-12-07","2026-12-08","2026-12-09","2026-12-10"],"only hours from Dec 6 change, shown before confirming");
// 2. the estimate's plan does not change
eq(plan,planCopy,"the plan object is untouched");
const pv=L.planVsFact(after,plan,P);
eq([pv.forecast.helperCost,pv.forecast.people.find(p=>p.id==="andriy").rate],[2800,35],"plan forecast keeps the plan's $35 (80 h × $35)");
// 3. plan vs fact after the change: hours per person by id; actual pay at dated rates (finished project)
eq(pv.people.map(p=>[p.id,p.plan,p.used,p.pct]),[["me",100,100,100],["andriy",80,80,100]],"hours per person, matched by id");
const done=L.planVsFact({...after,status:"done"},plan,P);
eq(done.actualOwnerPerHour,(9500-3000)/100,"actual: mine (9,500 − 3,000) ÷ 100 = $65 (dated rates)");
// 4. hours from the helper (and from GPS, which arrive the same way) and hand entries use the rate of their day
{
  const s0=proj([],[me,ch.member]);
  const rows=[{id:"i1",token:"t",worker:"Андрій",sid:"s",kind:"hours",payload:{date:"2026-12-03",hours:8},created_at:"2026-12-03T23:00:00Z"},
              {id:"i2",token:"t",worker:"Андрій",sid:"s",kind:"hours",payload:{date:"2026-12-08",hours:8},created_at:"2026-12-08T23:00:00Z"}];
  const r=applyRows([s0],rows,{newId:()=>"n",today:()=>"12/18/2026",payer:()=>undefined,rateOf:()=>35});
  const s1=r.list?r.list[0]:r.next?r.next[0]:r[0];
  ok(s1&&s1.workLog.length===2,"helper/GPS entries added");
  eq(S.crewSummary(s1).rows.find(x=>x.id==="pa").accrued,8*35+8*40,"Dec 3 at $35, Dec 8 at $40");
  const hand={...s1,workLog:[...s1.workLog,{id:"h",date:"12/04/26",workerId:"pa",hours:2}]};
  eq(S.crewSummary(hand).rows.find(x=>x.id==="pa").accrued,8*35+8*40+2*35,"hand entry «12/04/26» at $35");
}
// 5. the client sees no pay, rates or profit
{
  const t=S.statementTotals(after);
  const h=renderToStaticMarkup(React.createElement(InvoiceView,{d:{company:"K&V",contact:"",client:"Client",project:"Job",date:"",labor:after.labor.map(l=>({description:l.description,amount:l.amount})),
    pending:[],receipts:[],payments:after.payments.map(p=>({date:p.date,amount:p.amount,method:p.method})),totals:t,zelle:"",notes:"",due:S.dueNowOf(after,t)}}));
  ok(!/Андрій|\$35|\$40|rateHistory|accrued|profit|прибут/i.test(h),"invoice: no helper, rate or profit");
  const snap=buildQuoteSnapshot({client:"C",project:"P",items:[],locationMultiplier:1,includeFinish:true,totals:{labor:0,materials:0,supplies:0,finish:0,lineTotal:0,low:0,high:0},discount:0,discountLabel:"",grandTotal:0,notes:""});
  ok(!/hoursPlan|crew|rate/i.test(JSON.stringify(snap)),"estimate link: no plan or rates");
  ok(!JSON.stringify(t).match(/Андрій|crew|rate/),"project totals carry no crew or rates");
}
console.log(`C1 × C2 interaction: ${n} checks passed`);
