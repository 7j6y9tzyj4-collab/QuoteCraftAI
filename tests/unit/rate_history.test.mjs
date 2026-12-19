// PR C1: hours are paid at the rate in force on their day; a raise does not reprice past hours.
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
process.env.NEXT_PUBLIC_SUPABASE_URL||="http://127.0.0.1:9";process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||="test"; // the component imports the client; no network here
const S=await import("../../lib/statement.ts");
const {default:RateChange}=await import("../../components/RateChange.tsx");
const r2=x=>Math.round(x*100)/100;let n=0;const ok=(c,m)=>{assert.ok(c,m);n++};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const andriy={id:"a",name:"Андрій",rate:35},me={id:"me",name:"Я",rate:50,self:true};
const days=(from,cnt,h=10)=>Array.from({length:cnt},(_,i)=>{const d=new Date(from+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+i);
  return {id:"w"+from+i,date:d.toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric",timeZone:"UTC"}),workerId:"a",hours:h}});
const proj=(log,crew=[me,andriy],extra={})=>({id:"p",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:20000}],receipts:[],payments:[],crew,workLog:log,...extra});
const acc=(s,id="a")=>S.crewSummary(s).rows.find(r=>r.id===id).accrued;

// old data: no history, no entry rates → exactly as before
{
  const s=proj(days("2026-11-01",10));
  eq(acc(s),3500,"100 h × $35 as before");
  eq(S.rateOn(andriy,"11/05/2026"),35,"no history → member rate");
}
// the owner's example: 100 h at $35, raise to $40 from Dec 1, 100 h more → $7,500 (not $8,000)
{
  const s=proj([...days("2026-11-01",10),...days("2026-12-01",10)]);
  const prevNov=S.rateChange(proj(days("2026-11-01",10)),"a",40,"2026-12-01");
  eq([prevNov.rows.length,prevNov.diff],[0,0],"raise from Dec 1 changes no November hours");
  const ch=S.rateChange(s,"a",40,"2026-12-01");
  eq(ch.member.rateHistory,[{id:"rs:base",from:"",rate:35},{id:"rs:2026-12-01",from:"2026-12-01",rate:40}],"history: $35 from the start, $40 from Dec 1");
  eq([ch.rows.length,ch.diff],[10,500],"preview: the 10 December entries would go $35 → $40 (+$500)");
  const after={...s,crew:[me,ch.member]};
  eq(acc(after),7500,"100 × $35 + 100 × $40 = $7,500");
  eq(S.rateOn(ch.member,"11/30/2026"),35,"Nov 30 at $35");eq(S.rateOn(ch.member,"12/01/2026"),40,"Dec 1 at $40");
  // forgotten hours entered later for October still get $35
  const late={...after,workLog:[...after.workLog,{id:"late",date:"10/20/2026",workerId:"a",hours:8}]};
  eq(acc(late),7500+280,"back-dated 8 h → $35 rate of that day");
  // a second change keeps the first
  const ch2=S.rateChange(after,"a",45,"2027-01-01");
  eq(ch2.member.rateHistory.map(x=>x.rate),[35,40,45],"second change appends");
  eq([ch2.rows.length,acc({...after,crew:[me,ch2.member]})],[0,7500],"future date: nothing recorded changes");
  // payouts untouched
  const paid={...after,payouts:[{id:"x",date:"12/15/2026",workerId:"a",amount:3000}]};
  const r=S.crewSummary(paid).rows.find(x=>x.id==="a");eq([r.paid,r.owed],[3000,4500],"payouts as recorded; owed = 7,500 − 3,000");
}
// a back-dated change shows what changes before it is applied
{
  const s=proj([...days("2026-11-01",10)]);
  const ch=S.rateChange(s,"a",40,"2026-11-06");
  eq([ch.rows.length,ch.diff],[5,250],"from Nov 6: 5 entries × 10 h × $5 = +$250 shown before confirming");
  eq(acc(s),3500,"nothing changes until applied");
}
// an entry's own fixed rate wins; extra amounts stay
{
  const s=proj([{id:"e",date:"12/02/2026",workerId:"a",hours:10,rate:30},{id:"f",date:"12/03/2026",workerId:"a",hours:0,amount:60}]);
  eq(acc(s),360,"10 × $30 fixed + $60 extra");
}
// the same numbers everywhere pay is computed from hours (one function)
{
  const s=proj([...days("2026-11-01",10),...days("2026-12-01",10)]);const ch=S.rateChange(s,"a",40,"2026-12-01");
  const after={...s,crew:[me,ch.member]};
  const p=S.profitOf(after);eq(p.cost,7500,"profit uses the dated rates");
}
// the screen
{
  const s=proj(days("2026-11-01",10));
  const h=renderToStaticMarkup(React.createElement(RateChange,{st:s,member:andriy,onApply(){}}));
  ok(h.includes("Ставка зараз")&&h.includes("$35.00")&&h.includes("Змінити ставку"),"current rate and change button");
}
// Codex round 1
{
  const sched=S.rateChange(proj(days("2026-11-01",2)),"a",40,"2099-01-01").member;
  eq([sched.rate,S.currentRate(sched)],[35,35],"future raise: today still $35");
  const past=S.rateChange(proj(days("2026-11-01",2)),"a",40,"2026-11-02").member;
  eq(S.currentRate({...past,rate:35}),40,"the rate in force is read from history even if the snapshot is stale");
}
// Codex round 2: helper portal keeps the link-rate fallback for legacy data
{
  eq(S.helperDayRate({id:"a",name:"A",rate:0},35,"12/01/2026"),35,"no project rate, no history → link rate (as before)");
  eq(S.helperDayRate({id:"a",name:"A",rate:30},35,"12/01/2026"),30,"project rate wins over the link");
  eq(S.helperDayRate({id:"a",name:"A",rate:0,rateHistory:[{from:"",rate:0}]},35,"12/01/2026"),0,"explicit 0 in history respected");
  eq(S.helperDayRate({id:"a",name:"A",rate:0},35,"12/01/2026",{rate:0}),0,"explicit 0 on the entry respected");
  const m=S.rateChange(proj(days("2026-11-01",2)),"a",40,"2026-11-02").member;
  eq([S.helperDayRate(m,99,"11/01/2026"),S.helperDayRate(m,99,"11/02/2026")],[35,40],"with history: by day");
}
// Codex round 3: first history of a legacy member keeps the link rate for earlier days
{
  const legacy={id:"a",name:"A",rate:0};const s=proj([{id:"x",date:"12/01/2026",workerId:"a",hours:8}],[me,legacy]);
  const ch=S.rateChange(s,"a",40,"2026-12-18",35);
  eq(ch.member.rateHistory,[{id:"rs:base",from:"",rate:35},{id:"rs:2026-12-18",from:"2026-12-18",rate:40}],"baseline = link rate");
  eq(S.helperDayRate(ch.member,35,"12/01/2026")*8,280,"Dec 1 hours still $280 in the helper's portal");
  eq(S.rateChange(s,"a",40,"2026-12-18").member.rateHistory[0].rate,0,"without a link rate: 0 as in the books");
}
// Codex round 4: every date form the app accepts picks the right rate
{
  const m=S.rateChange(proj(days("2026-11-01",2)),"a",40,"2026-12-18").member;
  for(const d of ["12/20/2026","12/20/26","12.20.2026","2026-12-20"])eq(S.rateOn(m,d),40,`${d} → $40`);
  eq(S.rateOn(m,"12/17/26"),35,"12/17/26 → $35");
}
// owner's monthly earnings on a project still going: a later raise does not change an earlier month
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const owner={id:"me",name:"Я",rate:35,self:true};
  const st=(crew)=>({id:"p",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:10000}],receipts:[],payments:[],crew,
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8},{id:"d",date:"12/05/2026",workerId:"me",hours:8}]});
  const before=workEarnings([st([owner])],"2026-11").earned;
  eq(before,280,"November: 8 h × $35");
  const raised=S.rateChange(st([owner]),"me",40,"2026-12-01").member;
  eq(workEarnings([st([raised])],"2026-11").earned,280,"after a raise from Dec 1, November stays $280");
  eq(workEarnings([st([raised])],"2026-12").earned,320,"December: 8 h × $40");
}
// a rate decrease never lets dated earnings exceed the project value (cap kept across months)
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const owner={id:"me",name:"Я",rate:100,self:true};
  const st=(crew)=>({id:"q",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:1000}],receipts:[],payments:[],crew,
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:16},{id:"d",date:"12/05/2026",workerId:"me",hours:2}]});
  const lowered=S.rateChange(st([owner]),"me",10,"2026-12-01").member;
  const nov=workEarnings([st([lowered])],"2026-11").earned,dec=workEarnings([st([lowered])],"2026-12").earned;
  ok(nov<=1000,"November never above the $1,000 project value after a decrease");
  ok(Math.abs(nov+dec-1000)<0.02,"Nov + Dec = the project value when dated rates exceed it");
}
// monthly totals never exceed the work value after a discount (owner test request)
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const owner={id:"me",name:"Я",rate:100,self:true};
  const base={id:"z",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:1200}],receipts:[],payments:[],
    discounts:[{id:"d1",date:"2026-12-10",amount:200,kind:"amount"}],
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8},{id:"d",date:"12/05/2026",workerId:"me",hours:8}]};
  const net=S.statementTotals(base).labor;
  eq(net,1000,"labor after a $200 discount = $1,000");
  for(const [label,rate,from] of [["raise to $120",120,"2026-12-01"],["cut to $50",50,"2026-12-01"]]){
    const m=S.rateChange({...base,crew:[owner]},"me",rate,from).member;const st={...base,crew:[m]};
    const tot=r2(workEarnings([st],"2026-11").earned+workEarnings([st],"2026-12").earned);
    ok(tot<=net+0.01,`${label}: Nov + Dec ($${tot}) never above the discounted work value`);
  }
  const cut=S.rateChange({...base,crew:[owner]},"me",50,"2026-12-01").member;
  eq([workEarnings([{...base,crew:[cut]}],"2026-11").earned,workEarnings([{...base,crew:[cut]}],"2026-12").earned],[666.67,333.33],"dated $800 + $400 = $1,200 > $1,000 after discount → the $1,000 is split 2:1 by dated amounts");
}
// a rate cut to $0 keeps earlier months at their own dated rate
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const owner={id:"me",name:"Я",rate:35,self:true};
  const base={id:"y",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:10000}],receipts:[],payments:[],
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8},{id:"d",date:"12/05/2026",workerId:"me",hours:8}]};
  const z=S.rateChange({...base,crew:[owner]},"me",0,"2026-12-01").member;const st={...base,crew:[z]};
  eq([workEarnings([st],"2026-11").earned,workEarnings([st],"2026-12").earned],[280,0],"$0 from Dec 1: November stays $280, December $0 (not half the project)");
}
// GPT review: owner at $0 for all hours → $0 (not the whole project); cumulative split never a cent over
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const base={id:"v",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:10000}],receipts:[],payments:[],
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8}]};
  const z=S.rateChange({...base,crew:[{id:"me",name:"Я",rate:35,self:true}]},"me",0,"2026-11-01").member;
  eq(workEarnings([{...base,crew:[z]}],"2026-11").earned,0,"all hours at $0 → $0, not $10,000");
  // thirds: $100 over 3 equal months must add up to exactly $100.00
  const th={id:"t",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:100}],receipts:[],payments:[],
    crew:[{id:"me",name:"Я",rate:50,self:true}],
    workLog:[{id:"a",date:"10/10/2026",workerId:"me",hours:1},{id:"b",date:"11/10/2026",workerId:"me",hours:1},{id:"c",date:"12/10/2026",workerId:"me",hours:1}]};
  const tot=["2026-10","2026-11","2026-12"].reduce((a,m)=>a+workEarnings([th],m).earned,0);
  eq(Math.round(tot*100)/100,100,"dated $150 > $100 → split 3 ways adds up to exactly $100.00");
  const done={...th,crew:[{id:"me",name:"Я",rate:0,self:true}],status:"done"};
  const tot2=["2026-10","2026-11","2026-12"].reduce((a,m)=>a+workEarnings([done],m).earned,0);
  eq(Math.round(tot2*100)/100,100,"finished project split by hours also adds up to exactly $100.00");
}
// GPT regression: uncapped dated earnings, monthly rounding must not add a cent ($1,025.88, not $1,025.89)
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const own={id:"me",name:"Я",rate:35.5,self:true};
  const base={id:"g",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:1125.88}],receipts:[],payments:[],
    discounts:[{id:"d1",date:"2026-12-10",amount:100,kind:"amount"}],
    workLog:[{id:"s",date:"09/10/2026",workerId:"me",hours:7.25},{id:"o",date:"10/10/2026",workerId:"me",hours:7.25},
             {id:"n",date:"11/10/2026",workerId:"me",hours:7.25},{id:"d",date:"12/10/2026",workerId:"me",hours:7.25}]};
  eq(S.statementTotals(base).labor,1025.88,"labor after discount $1,025.88");
  const m=S.rateChange({...base,crew:[own]},"me",35,"2026-12-01").member;const st={...base,crew:[m]};
  const months=["2026-09","2026-10","2026-11","2026-12"].map(x=>workEarnings([st],x).earned);
  eq(Math.round(months.reduce((a,b)=>a+b,0)*100)/100,1025.88,"Sep–Dec add up to exactly $1,025.88");
  ok(months.every(x=>x>0),"each month has its own dated earnings");
}
console.log(`rate history: ${n} checks passed`);
// GPT round: entry's own rate, honest rate labels, explicit $0 never replaced by the link's rate
{
  process.env.NEXT_PUBLIC_SUPABASE_URL||="http://127.0.0.1:9";process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||="test";process.env.SUPABASE_SERVICE_ROLE_KEY||="test";
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const base={id:"e",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:10000}],receipts:[],payments:[]};
  const own={id:"me",name:"Я",rate:35,self:true};
  // 1) an entry with its own $50 rate: $400, not $280
  const e1=workEarnings([{...base,crew:[own],workLog:[{id:"a",date:"12/05/2026",workerId:"me",hours:8,rate:50}]}],"2026-12");
  eq(e1.earned,400,"8 h at the entry's own $50 = $400 (not $280)");
  // 2) a raise $35 → $40 from Dec 1: November's row shows × $35, not today's $40; a mixed month shows no single rate
  const m=S.rateChange({...base,crew:[own],workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8},{id:"d",date:"12/05/2026",workerId:"me",hours:8}]},"me",40,"2026-12-01").member;
  const st={...base,crew:[m],workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8},{id:"d",date:"12/05/2026",workerId:"me",hours:8},{id:"x",date:"12/20/2026",workerId:"me",hours:2,rate:50}]};
  const nov=workEarnings([st],"2026-11");
  eq([nov.earned,nov.rows[0].rate],[280,35],"November: $280 and the row says × $35");
  eq(workEarnings([st],"2026-12").rows[0].rate,-1,"December has $40 and $50 hours → «different rates», no single multiplier");
  // 3) helper portal: week label, explicit $0
  const V=await import("../../lib/workerView.ts");
  const w=V.weekOf([{date:"2026-12-14",hours:8,rate:40},{date:"2026-12-15",hours:8,rate:40}],"2026-12-14","2026-12-20",35);
  eq([w.hours,w.earned,[...w.rates]],[16,640,[40]],"week after a raise: 16 h × $40 = $640 (label × $40, not × $35)");
  eq([...V.weekOf([{date:"2026-12-14",hours:8,rate:35},{date:"2026-12-18",hours:8,rate:40}],"2026-12-14","2026-12-20",35).rates].length,2,"rates changed mid-week → two rates, no single multiplier");
  const zero=S.rateChange({...base,crew:[{id:"h",name:"Андрій",rate:35}],workLog:[]},"h",0,"2026-12-01").member;
  eq(V.projectRate(zero,35),0,"explicit $0 in the history is not replaced by the link's $35");
  eq(S.helperDayRate(zero,35,"2026-12-05"),0,"a day under an explicit $0 is $0, not the link's rate");
  eq(V.projectRate({id:"l",name:"Old",rate:0},35),35,"legacy member without history keeps the link-rate fallback");
}
console.log(`rate history (GPT round): ${n} checks passed`);
// Codex 58cac59: a first rate scheduled for later keeps earlier "unset" earnings; independent changes merge across devices
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const base={id:"f",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:10000}],receipts:[],payments:[],
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8}]};
  const unset={id:"me",name:"Я",rate:0,self:true};
  eq(workEarnings([{...base,crew:[unset]}],"2026-11").earned,10000,"owner without a rate: hours share as before ($10,000)");
  const r=S.rateChange({...base,crew:[unset]},"me",40,"2099-01-01");
  eq(r.rows.length,0,"scheduling a first rate in 2099 changes no entries");
  eq(workEarnings([{...base,crew:[r.member]}],"2026-11").earned,10000,"…and the November earnings stay $10,000 (not $0)");
  // mixed: unset November + $40 December → Dec dated, Nov gets the rest of the value by hours
  const m2=S.rateChange({...base,crew:[unset]},"me",40,"2026-12-01").member;
  const st={...base,crew:[m2],workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8},{id:"d",date:"12/05/2026",workerId:"me",hours:8}]};
  const nov=workEarnings([st],"2026-11").earned,dec=workEarnings([st],"2026-12").earned;
  eq([dec,nov],[320,9680],"Dec 8 h × $40 = $320; unset Nov hours take the rest ($9,680)");
  ok(nov+dec<=10000,"never above the work value");
  // explicit $0 change stays a set rate ($0)
  const z=S.rateChange({...base,crew:[{id:"me",name:"Я",rate:35,self:true}]},"me",0,"2026-11-01").member;
  eq(workEarnings([{...base,crew:[z]}],"2026-11").earned,0,"explicit $0 is a chosen rate, not unset");
  // merge across devices: steps carry ids, so two independent changes both survive merge3
  const M=await import("../../lib/merge3.ts");
  const c0={id:"h",name:"Андрій",rate:35};const st0={...base,crew:[c0],workLog:[]};
  const a=S.rateChange(st0,"h",40,"2026-12-01").member,b=S.rateChange(st0,"h",45,"2027-01-01").member;
  ok(a.rateHistory.every(x=>typeof x.id==="string")&&b.rateHistory.every(x=>typeof x.id==="string"),"every step has an id");
  const merged=M.merge3([{...st0}],[{...st0,crew:[a]}],[{...st0,crew:[b]}]);
  const hist=merged[0].crew[0].rateHistory.map(x=>x.from).sort();
  eq(hist,["","2026-12-01","2027-01-01"],"Dec $40 (device A) and Jan $45 (device B) both survive the merge");
}
console.log(`rate history (Codex 58cac59): ${n} checks passed`);
// Codex 8ae9cb3: capped earnings show no misleading multiplier; a negative work value (turnkey loss) is kept
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const own={id:"me",name:"Я",rate:100,self:true};
  const capped={id:"k",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:1000}],receipts:[],payments:[],crew:[own],
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:16}]};
  const r=workEarnings([capped],"2026-11");
  eq([r.earned,r.rows[0].rate],[1000,null],"16 h × $100 capped at $1,000 → no «× $100» caption");
  const loss={id:"q",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:1000}],matMode:"included",
    receipts:[{id:"r",date:"11/10/2026",store:"HD",amount:1200}],payments:[],crew:[own],
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:16}]};
  const tb=S.statementTotals(loss);eq(Math.round((tb.labor+tb.matKeep)*100)/100,-200,"turnkey: work value −$200");
  eq(workEarnings([loss],"2026-11").earned,-200,"active project: −$200 kept, not $0");
  eq(workEarnings([{...loss,status:"done"}],"2026-11").earned,-200,"finished project: −$200 kept");
}
console.log(`rate history (Codex 8ae9cb3): ${n} checks passed`);
// Codex 263cd6e: a $0 rate today still leaves earlier accruals in the crew summary
{
  const st={id:"c0",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],
    crew:[{id:"h",name:"Андрій",rate:35}],workLog:[{id:"a",date:"11/20/2026",workerId:"h",hours:8}]};
  const m=S.rateChange(st,"h",0,"2026-12-01").member;
  const row=S.crewSummary({...st,crew:[m]}).rows.find(r=>r.id==="h");
  eq([row.rate,row.accrued],[0,280],"today $0, but the $280 accrued before stays (the crew table shows it)");
}
console.log(`rate history (Codex 263cd6e): ${n} checks passed`);
// Codex 94a5bd9: the preview of a change for a legacy member compares against his link rate
{
  const st={id:"lg",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:5000}],receipts:[],payments:[],
    crew:[{id:"h",name:"Андрій",rate:0}],workLog:[{id:"a",date:"11/20/2026",workerId:"h",hours:8},{id:"b",date:"12/05/2026",workerId:"h",hours:8}]};
  const r=S.rateChange(st,"h",30,"2026-12-01",35);
  eq(r.rows.map(x=>[x.id,x.from,x.to,x.diff]),[["b",35,30,-40]],"link $35 → $30 from Dec 1: only the December entry, −$40 (not +$240)");
  eq(r.diff,-40,"total change −$40");
}
console.log(`rate history (Codex 94a5bd9): ${n} checks passed`);
// GPT 14d5757: an explicit $0 shows «× $0», not «50% of the work value»; an unset rate still shows the share
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const base={id:"z0",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:10000}],receipts:[],payments:[],
    workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:8},{id:"d",date:"12/05/2026",workerId:"me",hours:8}]};
  const z=S.rateChange({...base,crew:[{id:"me",name:"Я",rate:35,self:true}]},"me",0,"2026-11-01").member;
  const r=workEarnings([{...base,crew:[z]}],"2026-11").rows[0];
  eq([r.rate,workEarnings([{...base,crew:[z]}],"2026-11").earned],[0,0],"explicit $0: «8 год × $0», $0");
  const u=workEarnings([{...base,crew:[{id:"me",name:"Я",rate:0,self:true}]}],"2026-11").rows[0];
  eq([u.rate,u.share],[null,50],"never a rate: «50% вартості роботи» as before");
}
console.log(`rate history (GPT 14d5757): ${n} checks passed`);
// Codex 1699f14 / GPT: the percentage shown matches the amount ($1,000 of $1,000 → 100%, not 16%)
{
  const {workEarnings}=await import("../../components/MonthEarnings.tsx");
  const capped={id:"k2",client:"C",project:"P",notes:"",updatedAt:"",labor:[{id:"l",description:"w",amount:1000}],receipts:[],payments:[],
    crew:[{id:"me",name:"Я",rate:100,self:true}],workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:16}]};
  const r=workEarnings([capped],"2026-11").rows[0];
  eq([r.earned,r.share],[1000,100],"capped: $1,000 = 100% of the work value");
  const two={...capped,workLog:[{id:"n",date:"11/20/2026",workerId:"me",hours:12},{id:"d",date:"12/05/2026",workerId:"me",hours:4}]};
  const n2=workEarnings([two],"2026-11").rows[0],d2=workEarnings([two],"2026-12").rows[0];
  eq([n2.share+d2.share,Math.round((n2.earned+d2.earned)*100)/100],[100,1000],"split across months: 75% + 25% = 100%, $1,000");
}
console.log(`rate history (Codex 1699f14): ${n} checks passed`);
